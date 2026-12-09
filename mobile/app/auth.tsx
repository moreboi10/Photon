import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isSupabaseConfigured, supabase } from '@/services/supabase';

export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit() {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter both email and password.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) throw error;
      } else {
        const trimmedPhone = phone.trim();
        const trimmedName = fullName.trim();

        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              ...(trimmedName ? { full_name: trimmedName } : {}),
              ...(trimmedPhone ? { phone: trimmedPhone } : {}),
            },
          },
        });
        if (error) throw error;

        if (data.user && (trimmedPhone || trimmedName)) {
          await supabase.from('profiles').upsert({
            id: data.user.id,
            email: trimmedEmail,
            ...(trimmedPhone ? { phone: trimmedPhone } : {}),
            ...(trimmedName ? { full_name: trimmedName } : {}),
          });
        }

        if (!data.session) {
          Alert.alert(
            'Check your email',
            'We sent a confirmation link to verify your account before signing in.',
          );
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandBlock}>
            <View style={styles.logoCircle}>
              <Ionicons name="aperture" size={32} color="#0B0C10" />
            </View>
            <Text style={styles.brand}>PHOTON</Text>
            <Text style={styles.tagline}>Your Personal AI Photographer</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.modeTabs}>
              <Pressable
                style={[styles.modeTab, mode === 'login' && styles.modeTabActive]}
                onPress={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    mode === 'login' && styles.modeTabTextActive,
                  ]}
                >
                  Log In
                </Text>
              </Pressable>

              <Pressable
                style={[styles.modeTab, mode === 'signup' && styles.modeTabActive]}
                onPress={() => {
                  setMode('signup');
                  setErrorMsg(null);
                }}
              >
                <Text
                  style={[
                    styles.modeTabText,
                    mode === 'signup' && styles.modeTabTextActive,
                  ]}
                >
                  Sign Up
                </Text>
              </Pressable>
            </View>

            {!isSupabaseConfigured ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#FCA5A5" />
                <Text style={styles.errorText}>
                  Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env.local, then restart Expo.
                </Text>
              </View>
            ) : null}

            {errorMsg ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#FCA5A5" />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            ) : null}

            {mode === 'signup' ? (
              <View style={styles.field}>
                <Text style={styles.label}>Full Name (Optional)</Text>
                <TextInput
                  style={styles.input}
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Alex Rivera"
                  placeholderTextColor="#64748B"
                  autoCapitalize="words"
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor="#64748B"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Password</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                placeholderTextColor="#64748B"
                secureTextEntry
              />
            </View>

            {mode === 'signup' ? (
              <View style={styles.field}>
                <Text style={styles.label}>
                  Phone Number (Optional — for Contact Sharing)
                </Text>
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+1 555 019 2834"
                  placeholderTextColor="#64748B"
                  keyboardType="phone-pad"
                />
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.submitBtn,
                loading && styles.disabled,
                pressed && styles.pressed,
              ]}
              onPress={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color="#0B0C10" />
              ) : (
                <Text style={styles.submitText}>
                  {mode === 'login' ? 'Log In' : 'Create Account'}
                </Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    gap: 24,
  },
  brandBlock: {
    alignItems: 'center',
    gap: 8,
  },
  logoCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F5A623',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    color: '#F8FAFC',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 3,
  },
  tagline: {
    color: '#94A3B8',
    fontSize: 14,
  },
  card: {
    backgroundColor: '#14161D',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#232634',
    padding: 18,
    gap: 14,
  },
  modeTabs: {
    flexDirection: 'row',
    backgroundColor: '#0B0C10',
    borderRadius: 12,
    padding: 4,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#F5A623',
  },
  modeTabText: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: '#0B0C10',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(127, 29, 29, 0.75)',
    borderWidth: 1,
    borderColor: '#EF4444',
    padding: 10,
    borderRadius: 10,
  },
  errorText: {
    flex: 1,
    color: '#FEE2E2',
    fontSize: 13,
  },
  field: {
    gap: 6,
  },
  label: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 14,
  },
  submitBtn: {
    marginTop: 4,
    backgroundColor: '#F5A623',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  submitText: {
    color: '#0B0C10',
    fontSize: 15,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.85,
  },
});
