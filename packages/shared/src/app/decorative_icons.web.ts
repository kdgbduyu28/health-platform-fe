/// On the web Paper gives every icon role="img" and no name, so a screen reader
/// announces a nameless picture next to each checkbox, chip and back arrow. The
/// control around the icon already says what it does, so hide the icon itself,
/// as Paper does on native.
///
/// Paper has no setting for it. Its icons all read this one object as they are
/// drawn, from the build the web bundle uses (`module` in its package.json), so
/// it is changed here, once. If a Paper update moves it, the browser tests' axe
/// checks fail with "role-img-alt".
// eslint-disable-next-line @typescript-eslint/no-require-imports
const paper = require('react-native-paper/lib/module/components/MaterialCommunityIcon') as {
  accessibilityProps?: Record<string, unknown>;
};

if (paper.accessibilityProps) {
  delete paper.accessibilityProps.role;
  paper.accessibilityProps['aria-hidden'] = true;
}

export {};
