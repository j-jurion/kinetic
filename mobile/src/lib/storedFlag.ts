// A yes/no setting kept on the device (AsyncStorage), such as whether the dashboard calendar
// shows the training campaigns: the app's counterpart of the web's localStorage settings.
import { useCallback, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

/**
 * The flag stored under `key`, `fallback` until it is read or when it was never set, and a
 * setter that stores the new value. When storage fails the choice lasts until the app closes.
 */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(fallback)

  useEffect(() => {
    let live = true
    AsyncStorage.getItem(key)
      .then((stored) => {
        if (live && stored !== null) setValue(stored === '1')
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [key])

  const set = useCallback(
    (next: boolean) => {
      setValue(next)
      AsyncStorage.setItem(key, next ? '1' : '0').catch(() => undefined)
    },
    [key],
  )
  return [value, set]
}
