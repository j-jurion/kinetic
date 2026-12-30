"""A FIT reader and writer that keeps every message as its original bytes.

Watch files are full of undocumented fields, which the usual encoders drop. Whatever is not
changed here survives exactly, which merging two recordings (``ride_merge``) needs.
"""

import struct
from dataclasses import dataclass, field

from garmin_fit_sdk import CrcCalculator, Profile

# base type byte -> (struct code, invalid value)
BASE = {
    0x00: ("B", 0xFF),
    0x01: ("b", 0x7F),
    0x02: ("B", 0xFF),
    0x83: ("h", 0x7FFF),
    0x84: ("H", 0xFFFF),
    0x85: ("i", 0x7FFFFFFF),
    0x86: ("I", 0xFFFFFFFF),
    0x07: ("s", None),
    0x88: ("f", None),
    0x89: ("d", None),
    0x0A: ("B", 0),
    0x8B: ("H", 0),
    0x8C: ("I", 0),
    0x0D: ("B", 0xFF),
    0x8E: ("q", 0x7FFFFFFFFFFFFFFF),
    0x8F: ("Q", 0xFFFFFFFFFFFFFFFF),
    0x90: ("Q", 0),
}
TYPE_BYTE = {
    "enum": 0x00,
    "sint8": 0x01,
    "uint8": 0x02,
    "sint16": 0x83,
    "uint16": 0x84,
    "sint32": 0x85,
    "uint32": 0x86,
    "uint8z": 0x0A,
    "uint16z": 0x8B,
    "uint32z": 0x8C,
}
TIMESTAMP = 253


class FitError(Exception):
    """The file cannot be read or merged safely."""


@dataclass(frozen=True)
class Definition:
    num: int
    fields: tuple  # ((field_num, size, base_type), ...)
    dev_fields: tuple = ()
    endian: str = "<"

    @property
    def size(self):
        return sum(f[1] for f in self.fields) + sum(f[1] for f in self.dev_fields)


@dataclass
class Message:
    definition: Definition
    data: bytes
    touched: bool = field(default=False, compare=False)

    @property
    def num(self):
        return self.definition.num

    def _find(self, num):
        pos = 0
        for fnum, size, bt in self.definition.fields:
            if fnum == num:
                return pos, size, bt
            pos += size
        return None

    def has(self, num):
        return self._find(num) is not None

    def raw_list(self, num):
        """Raw values with invalids as None, or [] when absent or a string."""
        hit = self._find(num)
        if not hit:
            return []
        pos, size, bt = hit
        code, invalid = BASE.get(bt, ("B", 0xFF))
        width = struct.calcsize(code)
        if code == "s" or size % width:
            return []
        values = struct.unpack_from(
            f"{self.definition.endian}{size // width}{code}", self.data, pos
        )
        return [None if v == invalid or v != v else v for v in values]

    def raw(self, num):
        values = self.raw_list(num)
        return values[0] if values else None

    def set_raw(self, num, value, base_type):
        """Set a field to a raw scalar/list (None = invalid), adding it if missing."""
        values = list(value) if isinstance(value, (list, tuple)) else [value]
        hit = self._find(num)
        code, invalid = BASE[hit[2] if hit else base_type]
        width = struct.calcsize(code)
        if hit and hit[1] != width * len(values):
            raise FitError(f"Message {self.num} field {num} has an unexpected size")
        low, high = _limits(code)
        packed = struct.pack(
            f"{self.definition.endian}{len(values)}{code}",
            *(invalid if v is None else max(low, min(high, int(round(v)))) for v in values),
        )
        self._splice(num, hit, packed, base_type)

    def set_bytes(self, num, packed, base_type):
        self._splice(num, self._find(num), packed, base_type)

    def _splice(self, num, hit, packed, base_type):
        if hit:
            pos, size, _ = hit
            self.data = self.data[:pos] + packed + self.data[pos + size :]
        else:
            d = self.definition
            native = sum(f[1] for f in d.fields)
            self.data = self.data[:native] + packed + self.data[native:]
            self.definition = Definition(
                d.num, d.fields + ((num, len(packed), base_type),), d.dev_fields, d.endian
            )
        self.touched = True

    def dev_bytes(self):
        """[(field_num, developer_index, bytes)] for custom developer fields."""
        out, pos = [], sum(f[1] for f in self.definition.fields)
        for num, size, index in self.definition.dev_fields:
            out.append((num, index, self.data[pos : pos + size]))
            pos += size
        return out

    def add_dev_field(self, num, index, packed):
        d = self.definition
        self.data += packed
        self.definition = Definition(
            d.num, d.fields, d.dev_fields + ((num, len(packed), index),), d.endian
        )
        self.touched = True

    def copy(self):
        return Message(self.definition, self.data)


def _limits(code):
    bits = struct.calcsize(code) * 8
    if code.isupper():
        return 0, 2**bits - 2
    return -(2 ** (bits - 1)), 2 ** (bits - 1) - 2


def new_message(num):
    return Message(Definition(num, ()), b"", touched=True)


# --- named, scaled access using Garmin's published profile -----------------


def _build_names():
    return {
        num: {
            f["name"]: (fnum, TYPE_BYTE.get(f["base_type"]), f["scale"][0], f["offset"][0])
            for fnum, f in m["fields"].items()
        }
        for num, m in Profile["messages"].items()
        if num in (12, 18, 19, 20, 21, 34, 216)
    }


NAMES = _build_names()


def get(msg, name):
    num, _, scale, offset = NAMES[msg.num][name]
    value = msg.raw(num)
    if value is None or scale == 1 and offset == 0:
        return value
    return value / scale - offset


def put(msg, name, value):
    num, bt, scale, offset = NAMES[msg.num][name]
    scaled = [
        None if v is None else (v + offset) * scale
        for v in (value if isinstance(value, (list, tuple)) else [value])
    ]
    msg.set_raw(num, scaled, bt)


def put_existing(msg, name, value):
    if msg.has(NAMES[msg.num][name][0]):
        put(msg, name, value)


# --- file level ------------------------------------------------------------


def _crc(data):
    return CrcCalculator.calculate_crc(data, 0, len(data))


def parse(data: bytes) -> list[Message]:
    if len(data) < 14 or data[8:12] != b".FIT":
        raise FitError("Not a FIT file")
    header = data[0]
    body = struct.unpack_from("<I", data, 4)[0]
    end = header + body
    if len(data) < end + 2:
        raise FitError("FIT file is truncated")
    if len(data) > end + 2:
        raise FitError("Chained FIT files are not supported")
    if _crc(data[:end]) != struct.unpack_from("<H", data, end)[0]:
        raise FitError("FIT file is corrupt (checksum mismatch)")

    messages, slots, pos, last_ts = [], {}, header, None
    try:
        while pos < end:
            head = data[pos]
            pos += 1
            if not head & 0x80 and head & 0x40:
                endian = ">" if data[pos + 1] else "<"
                num = struct.unpack_from(endian + "H", data, pos + 2)[0]
                count = data[pos + 4]
                pos += 5
                fields = tuple(tuple(data[pos + 3 * i : pos + 3 * i + 3]) for i in range(count))
                pos += 3 * count
                dev = ()
                if head & 0x20:
                    count = data[pos]
                    pos += 1
                    dev = tuple(tuple(data[pos + 3 * i : pos + 3 * i + 3]) for i in range(count))
                    pos += 3 * count
                slots[head & 0x0F] = Definition(num, fields, dev, endian)
                continue
            compressed = bool(head & 0x80)
            d = slots[(head >> 5) & 0x03 if compressed else head & 0x0F]
            if pos + d.size > end:
                raise FitError("FIT file is corrupt (message overruns file)")
            msg = Message(d, data[pos : pos + d.size])
            pos += d.size
            if compressed:
                if last_ts is None:
                    raise FitError("Compressed timestamp without a reference")
                last_ts += ((head & 0x1F) - (last_ts & 0x1F)) & 0x1F
                msg.set_raw(TIMESTAMP, last_ts, 0x86)
                msg.touched = False
            else:
                last_ts = msg.raw(TIMESTAMP) or last_ts
            messages.append(msg)
    except (KeyError, IndexError, struct.error) as e:
        raise FitError(f"FIT file is corrupt ({e!r})") from e
    return messages


def serialize(messages) -> bytes:
    out, slots, order = bytearray(), {}, []
    for m in messages:
        d = m.definition
        if d not in slots:
            if len(slots) < 16:
                slot = len(slots)
            else:
                slot = slots.pop(order.pop(0))  # reuse the least recently used slot
            slots[d] = slot
            out.append(0x40 | (0x20 if d.dev_fields else 0) | slot)
            out += struct.pack("BB", 0, d.endian == ">") + struct.pack(d.endian + "H", d.num)
            out.append(len(d.fields))
            for f in d.fields:
                out += bytes(f)
            if d.dev_fields:
                out.append(len(d.dev_fields))
                for f in d.dev_fields:
                    out += bytes(f)
        else:
            order.remove(d)
        order.append(d)
        out.append(slots[d])
        out += m.data
    header = struct.pack("<BBHI4s", 14, 0x20, 21158, len(out), b".FIT")
    header += struct.pack("<H", _crc(header))
    data = header + bytes(out)
    return data + struct.pack("<H", _crc(data))
