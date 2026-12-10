// A date (or date and time) field that opens the system calendar when tapped: Android's
// calendar dialog, or an inline calendar in a sheet on iOS. The value stays a dd-mm-yyyy
// (dd-mm-yyyy HH:MM) string, like the text fields it replaces. The same as web/src/components/DateField.tsx.
import { useState } from 'react'
import { Modal, Platform, Pressable, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { formatDate, formatDateTime, parseDate, parseDateInput } from '@kinetic/shared/format/format'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '../lib/theme'
import { Icon } from './Icon'
import { Button, IconButton, T } from './ui'

export function DateField({ label, value, onChange, withTime = false, optional = false, style }: {
  label: string
  value: string
  onChange: (value: string) => void
  withTime?: boolean
  /** Offers a button to clear the date. */
  optional?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const current = parseDate(parseDateInput(value)) ?? null
  const [draft, setDraft] = useState<Date | null>(null)
  const format = (d: Date) => (withTime ? formatDateTime(d) : formatDate(d))

  const open = () => {
    const start = current ?? new Date()
    if (Platform.OS === 'android') {
      // Android has no combined dialog: the date, then (with withTime) the time
      DateTimePickerAndroid.open({
        value: start,
        mode: 'date',
        onChange: (event: DateTimePickerEvent, day?: Date) => {
          if (event.type !== 'set' || !day) return
          if (!withTime) return onChange(format(day))
          DateTimePickerAndroid.open({
            value: day,
            mode: 'time',
            is24Hour: true,
            onChange: (e: DateTimePickerEvent, time?: Date) => onChange(format(e.type === 'set' && time ? time : day)),
          })
        },
      })
    } else {
      setDraft(start)
    }
  }

  return (
    <View style={[{ gap: 4 }, style]}>
      <T muted style={{ fontSize: 11, fontWeight: '600' }}>{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable
          onPress={open}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value || 'not set'}`}
          accessibilityHint={withTime ? 'Opens a calendar to pick a date and time' : 'Opens a calendar to pick a date'}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderWidth: 1,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderColor: c.border,
            backgroundColor: c.card,
          }}
        >
          <T style={{ flex: 1, fontSize: 15, color: value ? c.text : c.muted }} numberOfLines={1}>
            {value || (withTime ? 'dd-mm-yyyy HH:MM' : 'dd-mm-yyyy')}
          </T>
          <Icon name="edit_calendar" size={20} color={c.muted} />
        </Pressable>
        {optional && !!value && <IconButton icon="close" size={20} onPress={() => onChange('')} label={`Clear ${label}`} />}
      </View>

      {Platform.OS === 'ios' && (
        <Modal visible={draft !== null} transparent animationType="slide" onRequestClose={() => setDraft(null)}>
          <Pressable style={{ flex: 1, backgroundColor: '#0006' }} onPress={() => setDraft(null)} accessibilityRole="button" accessibilityLabel="Close the calendar" />
          <View style={{ backgroundColor: c.card, paddingBottom: insets.bottom + 8, borderTopLeftRadius: 16, borderTopRightRadius: 16 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingTop: 8 }}>
              <Button title="Cancel" variant="text" onPress={() => setDraft(null)} />
              <T style={{ fontWeight: '700' }}>{label}</T>
              <Button
                title="Done"
                variant="text"
                onPress={() => {
                  if (draft) onChange(format(draft))
                  setDraft(null)
                }}
              />
            </View>
            {draft && (
              <DateTimePicker
                value={draft}
                mode={withTime ? 'datetime' : 'date'}
                display="inline"
                themeVariant={c.dark ? 'dark' : 'light'}
                accentColor={c.primary}
                onChange={(_event: DateTimePickerEvent, d?: Date) => d && setDraft(d)}
              />
            )}
          </View>
        </Modal>
      )}
    </View>
  )
}
