import type { ComponentProps } from 'react';
import { Chip, SegmentedButtons, type SegmentedButtonsProps } from 'react-native-paper';

import { PressedState } from './pressed_state';

/// A Paper chip that is on or off: a filter, a time to pick, a condition to
/// tick. Says so to screen readers, not by colour alone.
///
/// For a chip that only does something when tapped, use Paper's own.
export function ChoiceChip(props: ComponentProps<typeof Chip>) {
  return (
    <PressedState pressed={[props.selected === true]}>
      <Chip {...props} />
    </PressedState>
  );
}

/// Paper's segmented buttons, one of which is chosen, with the choice said to
/// screen readers. [label] says what is being chosen; it is not drawn.
export function Segmented<T extends string>({
  label,
  value,
  onValueChange,
  buttons,
  density,
  style,
}: {
  label?: string;
  value: T;
  onValueChange: (value: T) => void;
} & Pick<SegmentedButtonsProps<T>, 'buttons' | 'density' | 'style'>) {
  return (
    <PressedState label={label} pressed={buttons.map((b) => b.value === value)}>
      <SegmentedButtons value={value} onValueChange={onValueChange} buttons={buttons} density={density} style={style} />
    </PressedState>
  );
}
