import { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput,
  Alert, ActivityIndicator, Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuth, apiFetch } from '../../src/AuthContext';

type Admin = { id: string; email: string; name?: string; role: 'owner' | 'admin' };

export default function SettingsScreen() {
  const { user, signOut, token, refreshUser } = useAuth();
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const isOwner = user?.role === 'owner';
  const isAdmin = user?.role === 'admin';
  const isFull = isOwner || isAdmin || user?.has_pro;

  useEffect(() => {
    refreshUser();
    if (isOwner || isAdmin) loadAdmins();
  }, [isOwner, isAdmin]);

  const loadAdmins = async () => {
    const res = await apiFetch(token, '/api/admins');
    if (res.ok) {
      const data = await res.json();
      setAdmins(data.admins || []);
    }
  };

  const addAdmin = async () => {
    if (!newAdminEmail.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch(token, '/api/admins', {
        method: 'POST',
        body: JSON.stringify({ email: newAdminEmail.trim() }),
      });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        throw new Error(e.detail || 'Failed');
      }
      setNewAdminEmail('');
      setShowAdminModal(false);
      loadAdmins();
      Alert.alert('Admin added', 'They now bypass the paywall.');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setBusy(false);
    }
  };

  const removeAdmin = (email: string) => {
    Alert.alert('Remove admin?', email, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const res = await apiFetch(token, `/api/admins/${encodeURIComponent(email)}`, { method: 'DELETE' });
          if (res.ok) loadAdmins();
          else Alert.alert('Error', 'Failed to remove');
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="settings-screen">
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        <Text style={styles.title}>SETTINGS</Text>

        {/* Profile */}
        <View style={styles.card} testID="profile-card">
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(user?.name || user?.email || '?')[0]?.toUpperCase()}</Text>
          </View>
          <Text style={styles.name}>{user?.name || user?.email}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <View style={styles.badgeRow}>
            <View style={[styles.badge, user?.role === 'owner' ? styles.badgeOwner : user?.role === 'admin' ? styles.badgeAdmin : styles.badgeUser]}>
              <Text style={styles.badgeText}>{(user?.role || 'user').toUpperCase()}</Text>
            </View>
            <View style={[styles.badge, isFull ? styles.badgePro : styles.badgeFree]}>
              <Text style={styles.badgeText}>{isFull ? 'PRO · UNLIMITED' : 'FREE TIER'}</Text>
            </View>
          </View>
          {user?.pro_expires_at && !isOwner && !isAdmin && (
            <Text style={styles.expiry}>
              Pro active until {new Date(user.pro_expires_at).toLocaleDateString()}
            </Text>
          )}
        </View>

        {/* Subscription */}
        {!isOwner && !isAdmin && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>SUBSCRIPTION</Text>
            {!user?.has_pro ? (
              <TouchableOpacity
                style={styles.row}
                onPress={() => router.push('/paywall')}
                testID="upgrade-btn"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Upgrade to Pro</Text>
                  <Text style={styles.rowSub}>$9.99 / 30 days · Unlimited chat, voice & files</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#E11D48" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.row}
                onPress={() => router.push('/paywall')}
                testID="extend-btn"
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>Extend Pro</Text>
                  <Text style={styles.rowSub}>Add another 30 days</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Admin panel - visible to owner & admins */}
        {(isOwner || isAdmin) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>ADMIN PANEL</Text>
            <Text style={styles.sectionHint}>
              Owner & admins bypass the paywall automatically.
            </Text>
            {admins.map((a) => (
              <View key={a.id} style={styles.adminRow} testID={`admin-${a.email}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{a.email}</Text>
                  <Text style={styles.rowSub}>{a.role.toUpperCase()}</Text>
                </View>
                {isOwner && a.role !== 'owner' && (
                  <TouchableOpacity onPress={() => removeAdmin(a.email)} testID={`remove-admin-${a.email}`}>
                    <Ionicons name="trash-outline" size={20} color="#E11D48" />
                  </TouchableOpacity>
                )}
              </View>
            ))}
            {isOwner && (
              <TouchableOpacity
                style={styles.addAdminBtn}
                onPress={() => setShowAdminModal(true)}
                testID="add-admin-btn"
              >
                <Ionicons name="add" size={18} color="#F8FAFC" />
                <Text style={styles.addAdminText}>ADD ADMIN</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* About */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>ABOUT</Text>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Model</Text>
            <Text style={styles.rowValue}>Claude Sonnet 4.5</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Voice</Text>
            <Text style={styles.rowValue}>Onyx · Deep</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Version</Text>
            <Text style={styles.rowValue}>1.0.0</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.signOutBtn} onPress={signOut} testID="sign-out-btn">
          <Ionicons name="log-out-outline" size={18} color="#E11D48" />
          <Text style={styles.signOutText}>SIGN OUT</Text>
        </TouchableOpacity>
      </ScrollView>

      <Modal visible={showAdminModal} transparent animationType="fade" onRequestClose={() => setShowAdminModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard} testID="add-admin-modal">
            <Text style={styles.modalTitle}>ADD ADMIN</Text>
            <Text style={styles.modalSub}>They will bypass the paywall and get full access.</Text>
            <TextInput
              value={newAdminEmail}
              onChangeText={setNewAdminEmail}
              placeholder="email@example.com"
              placeholderTextColor="#475569"
              style={styles.modalInput}
              keyboardType="email-address"
              autoCapitalize="none"
              testID="new-admin-email"
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setShowAdminModal(false)}
              >
                <Text style={styles.modalCancelText}>CANCEL</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmit, busy && { opacity: 0.5 }]}
                onPress={addAdmin}
                disabled={busy}
                testID="confirm-add-admin"
              >
                {busy ? <ActivityIndicator color="#F8FAFC" /> : <Text style={styles.modalSubmitText}>ADD</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#030305' },
  title: { color: '#F8FAFC', fontSize: 14, letterSpacing: 4, fontWeight: '600', marginBottom: 20 },
  card: {
    backgroundColor: '#0A0A0F', borderRadius: 14, padding: 24, alignItems: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  avatar: {
    width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(225,29,72,0.2)',
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E11D48',
  },
  avatarText: { color: '#F8FAFC', fontSize: 24, fontWeight: '600' },
  name: { color: '#F8FAFC', fontSize: 18, marginTop: 12 },
  email: { color: '#94A3B8', fontSize: 12, marginTop: 4 },
  badgeRow: { flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap', justifyContent: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4 },
  badgeOwner: { backgroundColor: '#F59E0B' },
  badgeAdmin: { backgroundColor: '#F59E0B' },
  badgeUser: { backgroundColor: '#475569' },
  badgePro: { backgroundColor: '#10B981' },
  badgeFree: { backgroundColor: '#475569' },
  badgeText: { color: '#030305', fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  expiry: { color: '#94A3B8', fontSize: 11, marginTop: 10 },
  section: { marginTop: 28 },
  sectionTitle: { color: '#475569', fontSize: 10, letterSpacing: 2.5, marginBottom: 10 },
  sectionHint: { color: '#475569', fontSize: 11, marginBottom: 10, fontStyle: 'italic' },
  row: {
    flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: '#0A0A0F',
    borderRadius: 10, marginBottom: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
  },
  rowTitle: { color: '#F8FAFC', fontSize: 14 },
  rowSub: { color: '#94A3B8', fontSize: 11, marginTop: 3 },
  rowValue: { color: '#94A3B8', fontSize: 13 },
  adminRow: {
    flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: '#0A0A0F',
    borderRadius: 10, marginBottom: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
  },
  addAdminBtn: {
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    padding: 14, backgroundColor: '#E11D48', borderRadius: 10, marginTop: 8,
  },
  addAdminText: { color: '#F8FAFC', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
  signOutBtn: {
    flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center',
    padding: 16, marginTop: 28, borderRadius: 10, borderWidth: 1, borderColor: '#E11D48',
  },
  signOutText: { color: '#E11D48', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: '#12121A', borderRadius: 14, padding: 24, width: '100%', maxWidth: 420 },
  modalTitle: { color: '#F8FAFC', fontSize: 14, letterSpacing: 3, fontWeight: '700' },
  modalSub: { color: '#94A3B8', fontSize: 12, marginTop: 8, marginBottom: 16 },
  modalInput: {
    backgroundColor: '#030305', color: '#F8FAFC', padding: 14, borderRadius: 8,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', fontSize: 14,
  },
  modalCancel: { flex: 1, paddingVertical: 14, borderRadius: 8, alignItems: 'center', backgroundColor: '#1f1f2a' },
  modalCancelText: { color: '#94A3B8', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
  modalSubmit: { flex: 1, paddingVertical: 14, borderRadius: 8, alignItems: 'center', backgroundColor: '#E11D48' },
  modalSubmitText: { color: '#F8FAFC', fontSize: 12, letterSpacing: 2, fontWeight: '700' },
});
