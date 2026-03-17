import { useEffect, useState } from 'react';

interface WxtStorageItem<T> {
  getValue(): Promise<T>;
  setValue(value: T): Promise<void>;
  watch(callback: (newValue: T, oldValue: T) => void): () => void;
}

export function useChromeStorage<T>(
  storageItem: WxtStorageItem<T>,
  fallback: T,
): [T, (value: T) => Promise<void>] {
  const [value, setValue] = useState<T>(fallback);

  useEffect(() => {
    let cancelled = false;

    void storageItem.getValue().then((storedValue) => {
      if (!cancelled) {
        setValue(storedValue);
      }
    });

    const unwatch = storageItem.watch((newValue) => {
      if (!cancelled) {
        setValue(newValue);
      }
    });

    return () => {
      cancelled = true;
      unwatch();
    };
  }, [storageItem]);

  async function setStorageValue(newValue: T): Promise<void> {
    await storageItem.setValue(newValue);
    setValue(newValue);
  }

  return [value, setStorageValue];
}
