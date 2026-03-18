const WARNING_BYTES = 80 * 1024 * 1024;
const CRITICAL_BYTES = 120 * 1024 * 1024;

export type StoragePressureLevel = 'normal' | 'warning' | 'critical';

export interface StorageUsageSummary {
  usedBytes: number;
  usedMegabytes: number;
  level: StoragePressureLevel;
}

export async function getStorageUsageSummary(): Promise<StorageUsageSummary> {
  const usedBytes = await browser.storage.local.getBytesInUse(null);
  const usedMegabytes = Number((usedBytes / (1024 * 1024)).toFixed(1));

  let level: StoragePressureLevel = 'normal';
  if (usedBytes >= CRITICAL_BYTES) {
    level = 'critical';
  } else if (usedBytes >= WARNING_BYTES) {
    level = 'warning';
  }

  return {
    usedBytes,
    usedMegabytes,
    level,
  };
}
