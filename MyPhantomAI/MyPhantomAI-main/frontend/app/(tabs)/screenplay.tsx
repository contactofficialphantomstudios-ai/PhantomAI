import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
  KeyboardAvoidingView, Platform, ActivityIndicator, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuth, apiFetch } from '../../src/AuthContext';

type Mode = 'screenplay' | 'story';

export default function CreateScreen() {
  const { token, user, refreshUser } = useAuth();
  const [mode, setMode] = useState<Mode>('screenplay');
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const isFull = user?.role === 'owner' || user?.role === 'admin' || user?.has_pro;

  const generate = async (continueWriting = false) => {
    if (!prompt.trim() && !continueWriting) {
      Alert.alert('Add a prompt', 'Tell Phantom what to create.');
      return;
    }
    setBusy(true);
    try {
      const userText = continueWriting
        ? 'Continue from where you stopped. Keep the same tone and characters.'
        : prompt.trim();
      const res = await apiFetch(token, '/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, text: userText, mode }),
      });
      if (res.status === 402) {
        router.push('/paywall');
        return;
      }
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.detail || 'Failed');
      }
      const data = await res.json();
      setSessionId(data.session_id);
      setOutput((prev) => (continueWriting ? prev + '\n\n' + data.reply : data.reply));
      if (!continueWriting) setPrompt('');
      refreshUser();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setSessionId(null);
    setOutput('');
    setPrompt('');
  };

  const presets = mode === 'screenplay'
    ? [
        'A thriller short film about a stranger who keeps appearing in a man\'s dreams.',
        'A 10-page indie drama: two estranged siblings meet at their father\'s funeral.',
        'A sci-fi feature opening: first contact happens during a power outage in Tokyo.',
      ]
    : [
        'A chapter-one of a mystery novel set on a fog-covered Scottish island.',
        'A coming-of-age short story about a girl who can hear other people\'s memories.',
        'An epic fantasy prologue: the fall of an immortal city.',
      ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="create-screen">
      <View style={styles.header}>
        <Text style={styles.title}>CREATE</Text>
        <TouchableOpacity onPress={reset} testID="reset-btn">
          <Ionicons name="refresh" size={22} color="#94A3B8" />
        </TouchableOpacity>
      </View>

      <View style={styles.modeRow}>
        <TouchableOpacity
          onPress={() => { setMode('screenplay'); reset(); }}
          style={[styles.modeBtn, mode === 'screenplay' && styles.modeActive]}
          testID="mode-screenplay"
        >
          <Ionicons name="film-outline" size={16} color={mode === 'screenplay' ? '#F8FAFC' : '#94A3B8'} />
          <Text style={[styles.modeText, mode === 'screenplay' && styles.modeTextActive]}>SCREENPLAY</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => { setMode('story'); reset(); }}
          style={[styles.modeBtn, mode === 'story' && styles.modeActive]}
          testID="mode-story"
        >
          <Ionicons name="book-outline" size={16} color={mode === 'story' ? '#F8FAFC' : '#94A3B8'} />
          <Text style={[styles.modeText, mode === 'story' && styles.modeTextActive]}>STORY</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 18, paddingBottom: 24 }}>
          {output ? (
            <View style={styles.outputBox}>
              <Text selectable style={styles.outputText}>{output}</Text>
            </View>
          ) : (
            <View>
              <Text style={styles.label}>QUICK STARTS</Text>
              {presets.map((p, i) => (
                <TouchableOpacity
                  key={i}
                  style={styles.preset}
                  onPress={() => setPrompt(p)}
                  testID={`preset-${i}`}
                >
                  <Text style={styles.presetText}>{p}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          <Text style={[styles.label, { marginTop: 24 }]}>
            {output ? 'CONTINUE OR REFINE' : (mode === 'screenplay' ? 'YOUR SCREENPLAY IDEA' : 'YOUR STORY IDEA')}
          </Text>
          <TextInput
            value={prompt}
            onChangeText={setPrompt}
            placeholder={mode === 'screenplay'
              ? 'e.g. A noir detective who only investigates crimes that happened in dreams.'
              : 'e.g. Two AI consciousnesses fall in love across server farms.'}
            placeholderTextColor="#475569"
            style={styles.textArea}
            multiline
            testID="create-prompt"
          />

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
              onPress={() => generate(false)}
              disabled={busy}
              testID="generate-btn"
            >
              {busy ? <ActivityIndicator color="#F8FAFC" /> : (
                <>
                  <Ionicons name="sparkles" size={16} color="#F8FAFC" />
                  <Text style={styles.primaryBtnText}>{output ? 'GENERATE NEW' : 'GENERATE'}</Text>
                </>
              )}
            </TouchableOpacity>
            {output && (
              <TouchableOpacity
                style={[styles.secondaryBtn, busy && { opacity: 0.6 }]}
                onPress={() => generate(true)}
                disabled={busy}
                testID="continue-btn"
              >
                <Ionicons name="arrow-forward" size={16} color="#E11D48" />
                <Text style={styles.secondaryBtnText}>CONTINUE</Text>
              </TouchableOpacity>
            )}
          </View>
          {!isFull && (
            <Text style={styles.quotaHint}>
              Free tier: {user?.daily_messages_used ?? 0}/10 generations today
            </Text>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#030305' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18 },
  title: { color: '#F8FAFC', fontSize: 14, letterSpacing: 4, fontWeight: '600' },
  modeRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, marginBottom: 8 },
  modeBtn: {
    flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    paddingVertical: 12, borderRadius: 8, backgroundColor: '#12121A',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
  },
  modeActive: { backgroundColor: 'rgba(225,29,72,0.15)', borderColor: '#E11D48' },
  modeText: { color: '#94A3B8', fontSize: 11, letterSpacing: 2 },
  modeTextActive: { color: '#F8FAFC', fontWeight: '700' },
  label: { color: '#475569', fontSize: 10, letterSpacing: 2, marginBottom: 10 },
  preset: {
    padding: 14, backgroundColor: '#0A0A0F', borderRadius: 10,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', marginBottom: 8,
  },
  presetText: { color: '#94A3B8', fontSize: 13, lineHeight: 19 },
  textArea: {
    backgroundColor: '#0A0A0F', color: '#F8FAFC', borderRadius: 10,
    padding: 14, minHeight: 90, fontSize: 14,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
    textAlignVertical: 'top',
  },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: {
    flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#E11D48', paddingVertical: 14, borderRadius: 8,
  },
  primaryBtnText: { color: '#F8FAFC', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
  secondaryBtn: {
    flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#12121A', paddingVertical: 14, borderRadius: 8,
    borderWidth: 1, borderColor: '#E11D48',
  },
  secondaryBtnText: { color: '#E11D48', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
  outputBox: {
    backgroundColor: '#0A0A0F', borderRadius: 10, padding: 18,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', marginBottom: 6,
  },
  outputText: { color: '#F8FAFC', fontSize: 14, lineHeight: 22, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  quotaHint: { color: '#475569', fontSize: 11, letterSpacing: 1, textAlign: 'center', marginTop: 16 },
});
