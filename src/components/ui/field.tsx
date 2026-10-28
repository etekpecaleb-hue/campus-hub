import { useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Text } from './text';

type Props = {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  keyboardType?: KeyboardTypeOptions;
  autoFocus?: boolean;
  multiline?: boolean;
  maxLength?: number;
  onSubmitEditing?: () => void;
};

/** Labelled text input with optional prefix (e.g. +234), hint and error. */
export function Field({ label, value, onChangeText, placeholder, hint, error, prefix, suffix, keyboardType, autoFocus, multiline, maxLength, onSubmitEditing }: Props) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text variant="smallStrong">{label}</Text>
      <View
        style={[
          styles.box,
          { backgroundColor: t.surface, borderColor: error ? t.danger : focused ? t.primary : t.border },
          multiline && { height: 110, alignItems: 'flex-start', paddingTop: 12 },
        ]}>
        {prefix}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={t.textFaint}
          keyboardType={keyboardType}
          autoFocus={autoFocus}
          multiline={multiline}
          maxLength={maxLength}
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: t.text }, multiline && { height: '100%', textAlignVertical: 'top' }]}
        />
        {suffix}
      </View>
      {(error || hint) && (
        <Text variant="small" color={error ? 'danger' : 'textMuted'}>
          {error ?? hint}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: radius.lg, borderWidth: 1.5, paddingHorizontal: 14 },
  input: { flex: 1, height: '100%', fontFamily: fonts.medium, fontSize: 16, outlineWidth: 0 },
});
