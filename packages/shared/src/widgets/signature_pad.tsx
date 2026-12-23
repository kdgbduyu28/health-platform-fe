import { type Dispatch, type SetStateAction, useRef, useState } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import { Button, Text } from 'react-native-paper';
import Svg, { Path } from 'react-native-svg';

import { type SignaturePoint, movedEnough, signatureHeight, signaturePath, signaturePoint, signatureWidth } from '../models/signature';
import { useAppTheme } from '../theme/clinic_theme';

const aspectRatio = signatureWidth / signatureHeight;
const viewBox = `0 0 ${signatureWidth} ${signatureHeight}`;

/// A signature as it was drawn, from its stored path.
export function SignatureImage({ path, width = 240 }: { path: string; width?: number }) {
  const { colors } = useAppTheme();
  return (
    <View accessible accessibilityLabel="Signature">
      <Svg width={width} height={width / aspectRatio} viewBox={viewBox}>
        <Path d={path} stroke={colors.onSurface} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  );
}

/// Signs with a finger, a stylus or the mouse. The strokes belong to the
/// caller, so they survive a step back in the form. [onDrawing] tells it to
/// hold the page still while a finger is down.
export function SignaturePad({
  label,
  strokes,
  onChange,
  onDrawing,
}: {
  label: string;
  strokes: SignaturePoint[][];
  onChange: Dispatch<SetStateAction<SignaturePoint[][]>>;
  onDrawing?: (drawing: boolean) => void;
}) {
  const { colors } = useAppTheme();
  const [width, setWidth] = useState(0);
  /// Where the pad sits on the page, found as a finger lands. Later touches
  /// are measured from it: they may be over something else by then.
  const origin = useRef({ x: 0, y: 0 });
  const path = signaturePath(strokes);

  const at = (e: { nativeEvent: { pageX: number; pageY: number } }) =>
    signaturePoint(e.nativeEvent.pageX - origin.current.x, e.nativeEvent.pageY - origin.current.y, width);

  return (
    <View style={{ width: '100%', maxWidth: signatureWidth }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40 }}>
        <Text style={{ flex: 1, color: colors.onSurfaceVariant }}>{label}</Text>
        {path != null && (
          <Button compact icon="undo" onPress={() => onChange([])}>
            Clear
          </Button>
        )}
      </View>
      <View
        accessibilityRole="image"
        accessibilityLabel={label}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          const { pageX, pageY, locationX, locationY } = e.nativeEvent;
          origin.current = { x: pageX - locationX, y: pageY - locationY };
          onDrawing?.(true);
          const p = at(e);
          onChange((s) => [...s, [p]]);
        }}
        onResponderMove={(e) => {
          const p = at(e);
          onChange((s) => {
            const stroke = s[s.length - 1];
            if (stroke == null || !movedEnough(stroke[stroke.length - 1], p)) return s;
            return [...s.slice(0, -1), [...stroke, p]];
          });
        }}
        onResponderRelease={() => onDrawing?.(false)}
        onResponderTerminate={() => onDrawing?.(false)}
        style={[
          {
            width: '100%',
            aspectRatio,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainerHighest,
            overflow: 'hidden',
          },
          // Without it a browser scrolls the page instead of drawing.
          Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'crosshair', userSelect: 'none' } as unknown as ViewStyle),
        ]}
      >
        <View style={{ flex: 1, pointerEvents: 'none' }}>
          <Svg width="100%" height="100%" viewBox={viewBox}>
            <Path d="M40 156L560 156" stroke={colors.outlineVariant} strokeWidth={2} />
            {path != null && <Path d={path} stroke={colors.onSurface} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none" />}
          </Svg>
        </View>
      </View>
    </View>
  );
}
