import { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
  KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Image, Modal, FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { router } from 'expo-router';
import { useAuth, apiFetch } from '../../src/AuthContext';

type Msg = { id: string; role: string; text: string; created_at: string };
type Session = { id: string; title: string; mode: string; updated_at: string };
type Attachment =
  | { kind: 'image'; name: string; image_base64: string }
  | { kind: 'text'; name: string; text: string };

export default function ChatScreen() {
  const { token, user, refreshUser } = useAuth();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    loadSessions();
    return () => {
      if (soundRef.current) soundRef.current.unloadAsync();
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  const loadSessions = async () => {
    const res = await apiFetch(token, '/api/chat/sessions');
    if (res.ok) setSessions(await res.json());
  };

  const openSession = async (id: string) => {
    setSessionId(id);
    setDrawerOpen(false);
    const res = await apiFetch(token, `/api/chat/sessions/${id}/messages`);
    if (res.ok) setMessages(await res.json());
  };

  const newSession = () => {
    setSessionId(null);
    setMessages([]);
    setDrawerOpen(false);
    setAttachment(null);
  };

  const isFull = user?.role === 'owner' || user?.role === 'admin' || user?.has_pro;

  const pickFile = async () => {
    if (!isFull) {
      router.push('/paywall');
      return;
    }
    Alert.alert('Attach', 'Choose source', [
      { text: 'Photo', onPress: pickImage },
      { text: 'Document (PDF/TXT)', onPress: pickDocument },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed');
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      base64: true,
      quality: 0.7,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    let b64 = asset.base64;
    if (!b64 && asset.uri) {
      b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    }
    if (b64) setAttachment({ kind: 'image', name: asset.fileName || 'image.jpg', image_base64: b64 });
  };

  const pickDocument = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'text/plain', 'text/markdown', 'application/json', 'text/csv'],
      copyToCacheDirectory: true,
    });
    if (res.canceled) return;
    const file = res.assets[0];
    const form = new FormData();
    // @ts-ignore - RN FormData file
    form.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' });
    const r = await apiFetch(token, '/api/files/extract', { method: 'POST', body: form });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      return Alert.alert('Upload failed', e.detail || 'Unknown error');
    }
    const data = await r.json();
    if (data.kind === 'text') {
      setAttachment({ kind: 'text', name: data.file_name, text: data.text });
    } else if (data.kind === 'image') {
      setAttachment({ kind: 'image', name: data.file_name, image_base64: data.image_base64 });
    }
  };

  const send = async () => {
    if (!text.trim() && !attachment) return;
    setBusy(true);
    const payload: any = { session_id: sessionId, text: text.trim() || 'Please analyze.', mode: 'chat' };
    if (attachment?.kind === 'image') {
      payload.image_base64 = attachment.image_base64;
      payload.file_name = attachment.name;
    } else if (attachment?.kind === 'text') {
      payload.file_text = attachment.text;
      payload.file_name = attachment.name;
    }
    // Optimistic
    const tempUser: Msg = {
      id: 'tmp-' + Date.now(),
      role: 'user',
      text: (attachment ? `📎 ${attachment.name}\n` : '') + (text.trim() || 'Please analyze.'),
      created_at: new Date().toISOString(),
    };
    setMessages((m) => [...m, tempUser]);
    setText('');
    setAttachment(null);
    try {
      const res = await apiFetch(token, '/api/chat/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.status === 402) {
        router.push('/paywall');
        return;
      }
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.detail || 'Send failed');
      }
      const data = await res.json();
      setSessionId(data.session_id);
      setMessages((m) => [...m.filter((x) => x.id !== tempUser.id), data.user_message, data.assistant_message]);
      refreshUser();
      loadSessions();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to send');
      setMessages((m) => m.filter((x) => x.id !== tempUser.id));
    } finally {
      setBusy(false);
    }
  };

  const startRecording = async () => {
    if (!isFull) {
      router.push('/paywall');
      return;
    }
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) return Alert.alert('Microphone permission needed');
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      setRecording(recording);
    } catch (e: any) {
      Alert.alert('Recording error', e.message);
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    setTranscribing(true);
    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) return;
      const form = new FormData();
      // @ts-ignore
      form.append('file', { uri, name: 'voice.m4a', type: 'audio/m4a' });
      const r = await apiFetch(token, '/api/voice/transcribe', { method: 'POST', body: form });
      if (r.status === 402) {
        router.push('/paywall');
        return;
      }
      if (!r.ok) throw new Error('Transcription failed');
      const data = await r.json();
      setText((prev) => (prev ? prev + ' ' : '') + (data.text || ''));
    } catch (e: any) {
      Alert.alert('Voice error', e.message);
    } finally {
      setTranscribing(false);
    }
  };

  const speak = async (msg: Msg) => {
    if (!isFull) {
      router.push('/paywall');
      return;
    }
    try {
      if (playingId === msg.id && soundRef.current) {
        await soundRef.current.stopAsync();
        setPlayingId(null);
        return;
      }
      setPlayingId(msg.id);
      const r = await apiFetch(token, '/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: msg.text, voice: 'onyx' }),
      });
      if (!r.ok) throw new Error('TTS failed');
      const data = await r.json();
      const uri = `data:${data.mime_type};base64,${data.audio_base64}`;
      if (soundRef.current) await soundRef.current.unloadAsync();
      const { sound } = await Audio.Sound.createAsync({ uri });
      soundRef.current = sound;
      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) setPlayingId(null);
      });
      await sound.playAsync();
    } catch (e: any) {
      setPlayingId(null);
      Alert.alert('Audio error', e.message);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="chat-screen">
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => setDrawerOpen(true)} testID="open-sessions">
          <Ionicons name="menu" size={26} color="#F8FAFC" />
        </TouchableOpacity>
        <View style={{ alignItems: 'center' }}>
          <Text style={styles.headerTitle}>PHANTOM</Text>
          <Text style={styles.headerSub}>
            {isFull ? '∞ PRO' : `${user?.daily_messages_used ?? 0}/10 today`}
          </Text>
        </View>
        <TouchableOpacity onPress={newSession} testID="new-chat">
          <Ionicons name="create-outline" size={24} color="#F8FAFC" />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
        style={{ flex: 1 }}
      >
        {messages.length === 0 ? (
          <View style={styles.empty}>
            <Image
              source={{ uri: 'https://images.pexels.com/photos/12784315/pexels-photo-12784315.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940' }}
              style={styles.orb}
            />
            <Text style={styles.emptyTitle}>Ask me anything</Text>
            <Text style={styles.emptySub}>
              Code · Research · Strategy · Voice · Screenplays · Stories
            </Text>
          </View>
        ) : (
          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
          >
            {messages.map((m) => (
              <View
                key={m.id}
                testID={`msg-${m.role}`}
                style={[styles.bubble, m.role === 'user' ? styles.userBubble : styles.aiBubble]}
              >
                <Text style={styles.bubbleText}>{m.text}</Text>
                {m.role === 'assistant' && !m.id.startsWith('tmp-') && (
                  <TouchableOpacity onPress={() => speak(m)} style={styles.speakBtn} testID={`speak-${m.id}`}>
                    <Ionicons
                      name={playingId === m.id ? 'stop-circle' : 'volume-high'}
                      size={18}
                      color="#E11D48"
                    />
                  </TouchableOpacity>
                )}
              </View>
            ))}
            {busy && (
              <View style={[styles.bubble, styles.aiBubble]}>
                <ActivityIndicator color="#E11D48" />
              </View>
            )}
          </ScrollView>
        )}

        {/* Composer */}
        <View style={styles.composer}>
          {attachment && (
            <View style={styles.pill} testID="attachment-pill">
              <Ionicons
                name={attachment.kind === 'image' ? 'image' : 'document-text'}
                size={14}
                color="#F8FAFC"
              />
              <Text style={styles.pillText} numberOfLines={1}>{attachment.name}</Text>
              <TouchableOpacity onPress={() => setAttachment(null)}>
                <Ionicons name="close" size={14} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          )}
          <View style={styles.composerRow}>
            <TouchableOpacity onPress={pickFile} style={styles.iconBtn} testID="attach-btn">
              <Ionicons name="attach" size={22} color="#94A3B8" />
            </TouchableOpacity>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={transcribing ? 'Transcribing…' : 'Message Phantom…'}
              placeholderTextColor="#475569"
              style={styles.input}
              multiline
              maxLength={4000}
              editable={!transcribing}
              testID="chat-input"
            />
            {text.trim() || attachment ? (
              <TouchableOpacity
                onPress={send}
                style={[styles.sendBtn, busy && { opacity: 0.5 }]}
                disabled={busy}
                testID="send-btn"
              >
                <Ionicons name="arrow-up" size={20} color="#F8FAFC" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPressIn={startRecording}
                onPressOut={stopRecording}
                style={[styles.micBtn, recording && styles.micRecording]}
                testID="voice-record-button"
              >
                {transcribing ? (
                  <ActivityIndicator size="small" color="#F8FAFC" />
                ) : (
                  <Ionicons name="mic" size={22} color="#F8FAFC" />
                )}
              </TouchableOpacity>
            )}
          </View>
          {recording && (
            <Text style={styles.recHint}>Listening… release to send</Text>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Sessions drawer */}
      <Modal visible={drawerOpen} animationType="slide" onRequestClose={() => setDrawerOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#0A0A0F' }} testID="sessions-drawer">
          <View style={styles.drawerHeader}>
            <Text style={styles.drawerTitle}>CONVERSATIONS</Text>
            <TouchableOpacity onPress={() => setDrawerOpen(false)}>
              <Ionicons name="close" size={26} color="#F8FAFC" />
            </TouchableOpacity>
          </View>
          <FlatList
            data={sessions}
            keyExtractor={(s) => s.id}
            ListEmptyComponent={<Text style={styles.drawerEmpty}>No conversations yet</Text>}
            renderItem={({ item }) => (
              <TouchableOpacity onPress={() => openSession(item.id)} style={styles.sessionItem} testID={`session-${item.id}`}>
                <Ionicons
                  name={item.mode === 'screenplay' ? 'film-outline' : item.mode === 'story' ? 'book-outline' : 'chatbubble-outline'}
                  size={18}
                  color="#94A3B8"
                />
                <Text style={styles.sessionTitle} numberOfLines={1}>{item.title}</Text>
              </TouchableOpacity>
            )}
          />
          <TouchableOpacity onPress={newSession} style={styles.newBtn} testID="new-conversation-btn">
            <Ionicons name="add" size={20} color="#F8FAFC" />
            <Text style={styles.newBtnText}>NEW CONVERSATION</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#030305' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  headerTitle: { color: '#F8FAFC', fontSize: 16, letterSpacing: 4, fontWeight: '600' },
  headerSub: { color: '#475569', fontSize: 10, letterSpacing: 2, marginTop: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  orb: { width: 180, height: 180, borderRadius: 90, opacity: 0.7 },
  emptyTitle: { color: '#F8FAFC', fontSize: 28, fontWeight: '300', marginTop: 24, letterSpacing: -0.5 },
  emptySub: { color: '#475569', fontSize: 12, letterSpacing: 1, marginTop: 12, textAlign: 'center' },
  scroll: { flex: 1 },
  bubble: { padding: 14, borderRadius: 14, marginBottom: 10, maxWidth: '88%' },
  userBubble: { alignSelf: 'flex-end', backgroundColor: '#12121A', borderWidth: 1, borderColor: 'rgba(225,29,72,0.25)' },
  aiBubble: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.03)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  bubbleText: { color: '#F8FAFC', fontSize: 15, lineHeight: 22 },
  speakBtn: { marginTop: 8, alignSelf: 'flex-start' },
  composer: {
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#0A0A0F', padding: 12,
  },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1, color: '#F8FAFC', backgroundColor: '#12121A', borderRadius: 22,
    paddingHorizontal: 16, paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    maxHeight: 120, fontSize: 15,
  },
  sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#E11D48', alignItems: 'center', justifyContent: 'center' },
  micBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1f1f2a', alignItems: 'center', justifyContent: 'center' },
  micRecording: { backgroundColor: '#E11D48' },
  recHint: { color: '#E11D48', textAlign: 'center', marginTop: 8, fontSize: 11, letterSpacing: 1 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start',
    backgroundColor: '#12121A', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6,
    marginBottom: 8, maxWidth: '90%',
  },
  pillText: { color: '#F8FAFC', fontSize: 12, maxWidth: 200 },
  drawerHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: 18, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  drawerTitle: { color: '#F8FAFC', fontSize: 14, letterSpacing: 3, fontWeight: '600' },
  drawerEmpty: { color: '#475569', textAlign: 'center', padding: 32, fontSize: 13 },
  sessionItem: {
    flexDirection: 'row', gap: 12, alignItems: 'center',
    padding: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.04)',
  },
  sessionTitle: { color: '#F8FAFC', fontSize: 14, flex: 1 },
  newBtn: {
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    margin: 18, padding: 14, backgroundColor: '#E11D48', borderRadius: 8,
  },
  newBtnText: { color: '#F8FAFC', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
});
