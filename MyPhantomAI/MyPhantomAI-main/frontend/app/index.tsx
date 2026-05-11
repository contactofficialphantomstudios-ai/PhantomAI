import { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../src/AuthContext';

export default function Index() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (user) router.replace('/(tabs)/chat');
    else router.replace('/auth');
  }, [loading, user]);

  return (
    <View style={styles.container} testID="splash-screen">
      <Text style={styles.title}>MyPhantomAI</Text>
      <Text style={styles.tagline}>YOUR SELF-LEARNING AI</Text>
      <ActivityIndicator size="small" color="#E11D48" style={{ marginTop: 32 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#030305',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 42,
    fontWeight: '300',
    letterSpacing: -1,
  },
  tagline: {
    color: '#475569',
    fontSize: 11,
    letterSpacing: 4,
    marginTop: 8,
  },
});
