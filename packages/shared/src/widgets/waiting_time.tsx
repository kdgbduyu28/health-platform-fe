import { format } from 'date-fns';
import { useEffect, useState } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { Text } from 'react-native-paper';

import { elapsedLabel } from '../util/dates';

/// The time now, moving along every [everyMs] while the screen is open.
export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/// "Waiting 12 min · since 2:05 PM", counting up by itself.
export function WaitingTime({ label, from, style }: { label: string; from: Date; style?: StyleProp<TextStyle> }) {
  const now = useNow();
  return (
    <Text style={style}>
      {label} {elapsedLabel(from, now)} · since {format(from, 'h:mm a')}
    </Text>
  );
}
