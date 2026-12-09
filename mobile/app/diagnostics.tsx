import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { API_BASE_URL, guideLiveFrame } from '@/services/api';
import { isSupabaseConfigured, supabase } from '@/services/supabase';

// Valid 1x1 RGB JPEG encoded as base64 for live vision smoke-testing
const TINY_TEST_JPEG_BASE64 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdAB//2Q==';

type CheckStatus = 'pending' | 'pass' | 'fail';

interface DiagnosticResult {
  status: CheckStatus;
  detail: string;
  latencyMs?: number;
}

function StatusCard({
  title,
  result,
}: {
  title: string;
  result: DiagnosticResult;
}) {
  const badgeColor =
    result.status === 'pass'
      ? '#22C55E'
      : result.status === 'fail'
        ? '#EF4444'
        : '#F5A623';

  return (
    <View style={[styles.card, { borderColor: badgeColor }]}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{title}</Text>
        <View style={[styles.badge, { backgroundColor: badgeColor }]}>
          <Text style={styles.badgeText}>{result.status.toUpperCase()}</Text>
        </View>
      </View>
      <Text style={styles.cardDetail}>{result.detail}</Text>
      {result.latencyMs !== undefined ? (
        <Text style={styles.latencyText}>Latency: {result.latencyMs}ms</Text>
      ) : null}
    </View>
  );
}

export default function DiagnosticsScreen() {
  const [cameraPermission] = useCameraPermissions();

  const [healthResult, setHealthResult] = useState<DiagnosticResult>({
    status: 'pending',
    detail: 'Checking backend...',
  });
  const [authResult, setAuthResult] = useState<DiagnosticResult>({
    status: 'pending',
    detail: 'Checking Supabase Auth...',
  });
  const [cameraResult, setCameraResult] = useState<DiagnosticResult>({
    status: 'pending',
    detail: 'Checking camera permission...',
  });

  const [testingVision, setTestingVision] = useState(false);
  const [visionStatus, setVisionStatus] = useState<CheckStatus | null>(null);
  const [visionLatency, setVisionLatency] = useState<number | null>(null);
  const [visionOutput, setVisionOutput] = useState<string | null>(null);

  const runChecks = useCallback(async () => {
    // 1. Backend /health reachability
    const t0 = Date.now();
    try {
      const resp = await fetch(`${API_BASE_URL}/health`);
      const latencyMs = Date.now() - t0;
      if (!resp.ok) {
        setHealthResult({
          status: 'fail',
          detail: `${API_BASE_URL}/health returned HTTP ${resp.status}`,
          latencyMs,
        });
      } else {
        const json = await resp.json();
        const ok = Boolean(json.gemini_configured && json.supabase_connected);
        setHealthResult({
          status: ok ? 'pass' : 'fail',
          detail: `URL: ${API_BASE_URL}\nGemini: ${String(json.gemini_configured)} | Supabase: ${String(json.supabase_connected)}`,
          latencyMs,
        });
      }
    } catch (err) {
      setHealthResult({
        status: 'fail',
        detail: `${API_BASE_URL} unreachable: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs: Date.now() - t0,
      });
    }

    // 2. Supabase Auth session state
    const t1 = Date.now();
    try {
      if (!isSupabaseConfigured) {
        setAuthResult({
          status: 'fail',
          detail: 'EXPO_PUBLIC_SUPABASE_URL or ANON_KEY missing in mobile/.env.local',
          latencyMs: Date.now() - t1,
        });
      } else {
        const { data, error } = await supabase.auth.getSession();
        const latencyMs = Date.now() - t1;
        if (error) {
          setAuthResult({ status: 'fail', detail: error.message, latencyMs });
        } else if (data.session) {
          setAuthResult({
            status: 'pass',
            detail: `Signed in as ${data.session.user.email ?? data.session.user.id}`,
            latencyMs,
          });
        } else {
          setAuthResult({
            status: 'fail',
            detail: 'No active Supabase session',
            latencyMs,
          });
        }
      }
    } catch (err) {
      setAuthResult({
        status: 'fail',
        detail: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - t1,
      });
    }

    // 3. Camera permission status
    if (Platform.OS === 'web') {
      const hasMedia =
        typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
      setCameraResult({
        status: hasMedia ? 'pass' : 'fail',
        detail: hasMedia
          ? 'Browser mediaDevices.getUserMedia available'
          : 'Browser getUserMedia unavailable (HTTPS or localhost required)',
      });
    } else {
      const granted = Boolean(cameraPermission?.granted);
      setCameraResult({
        status: granted ? 'pass' : 'fail',
        detail: granted
          ? 'Native camera permission granted'
          : `Status: ${cameraPermission?.status ?? 'undetermined'}`,
      });
    }
  }, [cameraPermission?.granted, cameraPermission?.status]);

  useEffect(() => {
    runChecks();
  }, [runChecks]);

  async function handleTestLiveVision() {
    if (testingVision) return;
    setTestingVision(true);
    setVisionStatus('pending');
    setVisionOutput(null);

    const started = Date.now();
    try {
      const res = await guideLiveFrame({
        frameBase64: TINY_TEST_JPEG_BASE64,
      });
      setVisionLatency(Date.now() - started);
      setVisionStatus('pass');
      setVisionOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setVisionLatency(Date.now() - started);
      setVisionStatus('fail');
      setVisionOutput(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingVision(false);
    }
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>System Diagnostics</Text>
          <Text style={styles.subtitle}>Live backend, auth, camera, and Gemini checks</Text>
        </View>
        <Pressable style={styles.rerunBtn} onPress={runChecks}>
          <Ionicons name="refresh" size={16} color="#0B0C10" />
          <Text style={styles.rerunText}>Re-run</Text>
        </Pressable>
      </View>

      <StatusCard title="Backend API (/health)" result={healthResult} />
      <StatusCard title="Supabase Auth Session" result={authResult} />
      <StatusCard title="Camera Permission" result={cameraResult} />

      <View style={styles.visionCard}>
        <Text style={styles.cardTitle}>Live Gemini Vision Test</Text>
        <Text style={styles.cardDetail}>
          Sends a minimal generated test JPEG frame to POST /guide-live-frame.
        </Text>

        <Pressable
          style={[styles.visionBtn, testingVision && styles.disabled]}
          onPress={handleTestLiveVision}
          disabled={testingVision}
        >
          {testingVision ? (
            <ActivityIndicator color="#0B0C10" size="small" />
          ) : (
            <Ionicons name="flash" size={18} color="#0B0C10" />
          )}
          <Text style={styles.visionBtnText}>
            {testingVision ? 'Calling Gemini...' : 'Test Live Gemini Vision'}
          </Text>
        </Pressable>

        {visionOutput ? (
          <View
            style={[
              styles.outputBox,
              { borderColor: visionStatus === 'pass' ? '#22C55E' : '#EF4444' },
            ]}
          >
            {visionLatency !== null ? (
              <Text style={styles.latencyText}>Latency: {visionLatency}ms</Text>
            ) : null}
            <Text style={styles.outputMono}>{visionOutput}</Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 22,
    fontWeight: '800',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 12,
  },
  rerunBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F5A623',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  rerunText: {
    color: '#0B0C10',
    fontSize: 12,
    fontWeight: '800',
  },
  card: {
    backgroundColor: '#14161D',
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
    gap: 6,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: {
    color: '#0B0C10',
    fontSize: 10,
    fontWeight: '800',
  },
  cardDetail: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 19,
  },
  latencyText: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '600',
  },
  visionCard: {
    backgroundColor: '#14161D',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#232634',
    padding: 14,
    gap: 10,
  },
  visionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#38BDF8',
    paddingVertical: 13,
    borderRadius: 12,
  },
  visionBtnText: {
    color: '#0B0C10',
    fontSize: 14,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.6,
  },
  outputBox: {
    backgroundColor: '#0B0C10',
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  outputMono: {
    color: '#E2E8F0',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
