import { useLocalSearchParams } from 'expo-router';

import { PublicFormScreen } from '../../../src/public_form_screen';

export default function PublicForm() {
  const { code } = useLocalSearchParams<{ code: string }>();
  return <PublicFormScreen key={code} code={code} />;
}
