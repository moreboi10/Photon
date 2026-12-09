import type { Session } from '@supabase/supabase-js';
import { DarkTheme, Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { supabase } from '@/services/supabase';

const PhotonDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: '#0B0C10',
    card: '#11131A',
    text: '#F8FAFC',
    border: '#232634',
    primary: '#F5A623',
  },
};

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const [session, setSession] = useState<Session | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session ?? null);
        setAuthLoaded(true);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoaded(true);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authLoaded) return;
    const inAuthScreen = segments[0] === 'auth';

    if (!session && !inAuthScreen) {
      router.replace('/auth');
    } else if (session && inAuthScreen) {
      router.replace('/(tabs)');
    }
  }, [authLoaded, session, segments, router]);

  if (!authLoaded) {
    return (
      <View style={styles.outerShell}>
        <View style={[styles.appFrame, Platform.OS === 'web' && styles.webContainer]}>
          <View style={styles.loader}>
            <StatusBar style="light" />
            <ActivityIndicator color="#F5A623" size="large" />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.outerShell}>
      <View style={[styles.appFrame, Platform.OS === 'web' && styles.webContainer]}>
        <ThemeProvider value={PhotonDarkTheme}>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#0B0C10' },
              headerTintColor: '#F8FAFC',
              contentStyle: { backgroundColor: '#0B0C10' },
            }}
          >
            <Stack.Screen name="auth" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen
              name="card/[id]"
              options={{
                title: 'Picture Card',
                headerBackTitle: 'Back',
              }}
            />
            <Stack.Screen
              name="diagnostics"
              options={{
                title: 'Diagnostics',
                headerBackTitle: 'Back',
              }}
            />
          </Stack>
        </ThemeProvider>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerShell: {
    flex: 1,
    backgroundColor: '#06070A',
  },
  appFrame: {
    flex: 1,
    width: '100%',
    backgroundColor: '#0B0C10',
  },
  webContainer: {
    maxWidth: 480,
    alignSelf: 'center',
    width: '100%',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#1B1E2B',
  },
  loader: {
    flex: 1,
    backgroundColor: '#0B0C10',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
