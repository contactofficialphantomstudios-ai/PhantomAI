import { useEffect, useState, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator,
  Alert, Image, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth, apiFetch } from '../src/AuthContext';

export default function Paywall() {
  const { token, user, refreshUser } = useAuth();
  const params = useLocalSearchParams<{ session_id?: string; result?: string }>();
  const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const polled = useRef(false);

  useEffect(() => {
    if (params.session_id && !polled.current) {
      polled.current = true;
      pollStatus(params.session_id as string);
    }
  }, [params.session_id]);

  const pollStatus = async (sid: string) => {
    setPolling(true);
    let attempts = 0;
    while (attempts < 15) {
      try {
        const r = await apiFetch(token, `/api/payments/status/${sid}`);
        if (r.ok) {
          const data = await r.json();
          if (data.payment_status === 'paid') {
            await refreshUser();
            setPolling(false);
            Alert.alert('Welcome to Pro 👑', 'Unlimited access activated for 30 days.', [
              { text: 'Continue', onPress: () => router.replace('/(tabs)/chat') },
            ]);
            return;
          }
          if (data.status === 'expired') {
            setPolling(false);
            Alert.alert('Checkout expired', 'Please try again.');
            return;
          }
        }
      } catch {}
      attempts++;
      await new Promise((r) => setTimeout(r, 2000));
    }
    setPolling(false);
  };

  const upgrade = async () => {
    setBusy(true);
    try {
      const r = await apiFetch(token, '/api/payments/checkout', { method: 'POST' });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.detail || 'Checkout error');
      }
      const data = await r.json();
      if (Platform.OS === 'web') {
        window.location.href = data.url;
      } else {
        await WebBrowser.openBrowserAsync(data.url);
        // After browser dismissal, poll
        polled.current = true;
        pollStatus(data.session_id);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setBusy(false);
    }
  };

  const features = [
    'Unlimited Claude Sonnet 4.5 chat',
    'Voice chat — Phantom\'s deep voice replies',
    'Voice input — talk to Phantom',
    'File embed — PDFs, images, code, docs',
    'Screenplay writer with cinematic formatting',
    'Story & novel mode for long-form fiction',
    'Priority response speed',
  ];

  return (
    <SafeAreaView style={styles.safe} testID="paywall-screen">
      <Image
        source={{ uri: 'https://images.pexels.com/photos/12564248/pexels-photo-12564248.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940' }}
        style={styles.bg}
      />
      <View style={styles.bgOverlay} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} testID="close-paywall">
          <Ionicons name="close" size={28} color="#F8FAFC" />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.eyebrow}>UNLOCK PHANTOM</Text>
        <Text style={styles.title}>Pro</Text>
        <View style={styles.priceRow}>
          <Text style={styles.price}>$9.99</Text>
          <Text style={styles.period}>/ 30 days</Text>
        </View>

        <View style={styles.featureList}>
          {features.map((f, i) => (
            <View key={i} style={styles.feature} testID={`feature-${i}`}>
              <Ionicons name="checkmark-circle" size={18} color="#10B981" />
              <Text style={styles.featureText}>{f}</Text>
            </View>
          ))}
        </View>

        {polling ? (
          <View style={styles.pollBox}>
            <ActivityIndicator color="#E11D48" />
            <Text style={styles.pollText}>Confirming your payment…</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.cta, busy && { opacity: 0.6 }]}
            onPress={upgrade}
            disabled={busy}
            testID="paywall-subscribe-button"
          >
            {busy ? (
              <ActivityIndicator color="#F8FAFC" />
            ) : (
              <>
                <Ionicons name="flash" size={18} color="#F8FAFC" />
                <Text style={styles.ctaText}>UPGRADE NOW</Text>
              </>
            )}
          </TouchableOpacity>
        )}

        <Text style={styles.fine}>Test mode · No real charge. Secured by Stripe.</Text>

        {user?.role === 'owner' && (
          <Text style={styles.ownerHint}>
            {"👑 You're the Owner — you already have full access. No payment needed."}
          </Text>
        )}
        {user?.role === 'admin' && (
          <Text style={styles.ownerHint}>
            {"⚡ You're an Admin — full access included."}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#030305' },
  bg: { position: 'absolute', width: '100%', height: '100%', opacity: 0.15 },
  bgOverlay: { position: 'absolute', width: '100%', height: '100%', backgroundColor: '#030305', opacity: 0.5 },
  header: { padding: 18, alignItems: 'flex-end' },
  scroll: { padding: 24, paddingBottom: 40 },
  eyebrow: { color: '#E11D48', fontSize: 11, letterSpacing: 4, fontWeight: '700', marginBottom: 8 },
  title: { color: '#F8FAFC', fontSize: 56, fontWeight: '200', letterSpacing: -2 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8, marginBottom: 28 },
  price: { color: '#F8FAFC', fontSize: 36, fontWeight: '600' },
  period: { color: '#94A3B8', fontSize: 14, marginLeft: 8 },
  featureList: { gap: 14 },
  feature: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  featureText: { color: '#F8FAFC', fontSize: 14, flex: 1 },
  cta: {
    flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#E11D48', paddingVertical: 18, borderRadius: 10, marginTop: 32,
  },
  ctaText: { color: '#F8FAFC', fontSize: 14, letterSpacing: 3, fontWeight: '700' },
  fine: { color: '#475569', fontSize: 11, textAlign: 'center', marginTop: 14 },
  pollBox: { alignItems: 'center', gap: 12, marginTop: 32 },
  pollText: { color: '#94A3B8', fontSize: 13, letterSpacing: 1 },
  ownerHint: { color: '#F59E0B', fontSize: 13, textAlign: 'center', marginTop: 24, fontWeight: '600' },
});
