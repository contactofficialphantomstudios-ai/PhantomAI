import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, Image, ActivityIndicator, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/AuthContext';

export default function AuthScreen() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email || !password) {
      Alert.alert('Missing info', 'Email and password are required.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') await signIn(email.trim(), password);
      else await signUp(email.trim(), password, name.trim() || undefined);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} testID="auth-screen">
      <Image
        source={{ uri: 'https://images.pexels.com/photos/12564248/pexels-photo-12564248.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940' }}
        style={styles.bgImage}
      />
      <View style={styles.bgOverlay} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text style={styles.title}>MyPhantomAI</Text>
            <Text style={styles.tagline}>SELF-LEARNING · VOICE · CREATIVE</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.tabs}>
              <TouchableOpacity
                onPress={() => setMode('login')}
                style={[styles.tab, mode === 'login' && styles.tabActive]}
                testID="tab-login"
              >
                <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Sign In</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setMode('signup')}
                style={[styles.tab, mode === 'signup' && styles.tabActive]}
                testID="tab-signup"
              >
                <Text style={[styles.tabText, mode === 'signup' && styles.tabTextActive]}>Sign Up</Text>
              </TouchableOpacity>
            </View>

            {mode === 'signup' && (
              <>
                <Text style={styles.label}>NAME</Text>
                <TextInput
                  testID="input-name"
                  value={name}
                  onChangeText={setName}
                  placeholder="Your name"
                  placeholderTextColor="#475569"
                  style={styles.input}
                  autoCapitalize="words"
                />
              </>
            )}

            <Text style={styles.label}>EMAIL</Text>
            <TextInput
              testID="input-email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor="#475569"
              style={styles.input}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.label}>PASSWORD</Text>
            <TextInput
              testID="input-password"
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              placeholderTextColor="#475569"
              style={styles.input}
              secureTextEntry
            />

            <TouchableOpacity
              testID="submit-auth"
              onPress={submit}
              disabled={busy}
              style={[styles.cta, busy && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color="#F8FAFC" />
              ) : (
                <Text style={styles.ctaText}>
                  {mode === 'login' ? 'ENTER PHANTOM' : 'CREATE ACCOUNT'}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <Text style={styles.footnote}>
            By continuing you agree to our Terms & Privacy.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#030305' },
  bgImage: { position: 'absolute', width: '100%', height: '100%', opacity: 0.18 },
  bgOverlay: { position: 'absolute', width: '100%', height: '100%', backgroundColor: '#030305', opacity: 0.55 },
  scroll: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  brand: { alignItems: 'center', marginBottom: 36 },
  title: { color: '#F8FAFC', fontSize: 38, fontWeight: '300', letterSpacing: -1 },
  tagline: { color: '#94A3B8', fontSize: 10, letterSpacing: 3, marginTop: 6 },
  card: {
    backgroundColor: '#0A0A0F',
    borderRadius: 12,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  tabs: { flexDirection: 'row', marginBottom: 20, gap: 8 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 6, backgroundColor: '#12121A' },
  tabActive: { backgroundColor: 'rgba(225,29,72,0.15)', borderWidth: 1, borderColor: '#E11D48' },
  tabText: { color: '#94A3B8', fontSize: 13, letterSpacing: 1 },
  tabTextActive: { color: '#F8FAFC', fontWeight: '600' },
  label: { color: '#475569', fontSize: 10, letterSpacing: 2, marginTop: 16, marginBottom: 6 },
  input: {
    backgroundColor: '#12121A',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  cta: {
    backgroundColor: '#E11D48',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 24,
  },
  ctaText: { color: '#F8FAFC', fontSize: 13, letterSpacing: 2, fontWeight: '700' },
  footnote: { color: '#475569', fontSize: 11, textAlign: 'center', marginTop: 24 },
});
