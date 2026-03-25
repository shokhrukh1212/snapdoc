import { useEffect, useState } from 'react';

interface WxtStorageItem<T> {
  getValue(): Promise<T>;
  setValue(value: T): Promise<void>;
  watch(callback: (newValue: T, oldValue: T) => void): () => void;
}

const storageItemCache = new WeakMap<object, unknown>();

export function useChromeStorage<T>(
  storageItem: WxtStorageItem<T>,
  fallback: T,
): [T, (value: T) => Promise<void>, boolean] {
  const cachedValue = storageItemCache.get(storageItem as object);
  const hasCachedValue = storageItemCache.has(storageItem as object);
  const [value, setValue] = useState<T>(
    hasCachedValue ? (cachedValue as T) : fallback,
  );
  const [isHydrated, setIsHydrated] = useState(hasCachedValue);

  useEffect(() => {
    let cancelled = false;

    void storageItem.getValue().then((storedValue) => {
      if (!cancelled) {
        storageItemCache.set(storageItem as object, storedValue);
        setValue(storedValue);
        setIsHydrated(true);
      }
    });

    const unwatch = storageItem.watch((newValue) => {
      if (!cancelled) {
        storageItemCache.set(storageItem as object, newValue);
        setValue(newValue);
        setIsHydrated(true);
      }
    });

    return () => {
      cancelled = true;
      unwatch();
    };
  }, [storageItem]);

  async function setStorageValue(newValue: T): Promise<void> {
    await storageItem.setValue(newValue);
    storageItemCache.set(storageItem as object, newValue);
    setValue(newValue);
    setIsHydrated(true);
  }

  return [value, setStorageValue, isHydrated];
}
