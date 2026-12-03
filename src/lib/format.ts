import type { CabinClass } from '../types';

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTime(isoString: string): string {
  const d = new Date(isoString);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
}

export function formatDateShort(isoOrDate: string): string {
  const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T12:00:00Z`) : new Date(isoOrDate);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatCabin(cabin: CabinClass | string): string {
  switch (cabin) {
    case 'economy':
      return 'Economy';
    case 'premium_economy':
      return 'Premium Economy';
    case 'business':
      return 'Business';
    case 'first':
      return 'First Class';
    default:
      return cabin;
  }
}

export function formatBookingStatus(status: string): { label: string; tone: 'green' | 'amber' | 'red' | 'slate' } {
  switch (status) {
    case 'confirmed':
      return { label: 'Confirmed', tone: 'green' };
    case 'pending_payment':
      return { label: 'Pending Payment', tone: 'amber' };
    case 'payment_failed':
      return { label: 'Payment Failed', tone: 'red' };
    case 'change_requested':
      return { label: 'Change Requested', tone: 'amber' };
    case 'cancellation_requested':
      return { label: 'Cancellation Pending', tone: 'amber' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'slate' };
    case 'refunded':
      return { label: 'Simulated Refund Issued', tone: 'green' };
    default:
      return { label: status, tone: 'slate' };
  }
}

export function addDaysFromToday(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
