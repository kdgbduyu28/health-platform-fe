import { Platform, View } from 'react-native';
import { HelperText } from 'react-native-paper';

/// What ties a field to the [FieldMessage] under it: whether it is wrong, and
/// where the message is, so a screen reader reads both on reaching the field.
/// Give both the same id, from useId. For the web; native has no such links.
export function fieldAria(id: string, error?: string | null, helperText?: string | null) {
  if (Platform.OS !== 'web') return {};
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || helperText ? id : undefined,
  };
}

/// The same for a group of choices. Only a single field can be "invalid" to a
/// screen reader, so the group is marked for focusFirstInvalid instead.
export function groupAria(id: string, error?: string | null) {
  if (Platform.OS !== 'web' || !error) return {};
  return { 'aria-describedby': id, dataSet: { invalid: 'true' } };
}

/// The line under a field: its error, else its hint.
///
/// The error's box is there before the error is. Screen readers announce what
/// changes inside a live region, and often miss a region that arrives already
/// filled. Hints stay outside it: they are read on reaching the field.
export function FieldMessage({ id, error, helperText }: { id: string; error?: string | null; helperText?: string | null }) {
  return (
    <>
      <View aria-live="polite">
        {error ? (
          <HelperText nativeID={id} type="error" visible>
            {error}
          </HelperText>
        ) : null}
      </View>
      {!error && helperText ? (
        <HelperText nativeID={id} type="info" visible>
          {helperText}
        </HelperText>
      ) : null}
    </>
  );
}
