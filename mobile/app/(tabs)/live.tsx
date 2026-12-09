import { Ionicons } from '@expo/vector-icons';
import { CameraView, type CameraType, useCameraPermissions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CapturedPhotoModal } from '@/components/CapturedPhotoModal';
import {
  buildReferenceCardPayload,
  fetchCardById,
  fetchCards,
  guideLiveFrame,
} from '@/services/api';
import {
  getActiveReferenceCard,
  setActiveReferenceCard,
} from '@/services/liveReferenceStore';
import type { LiveGuidanceResponse, PictureCard } from '@/types/pictureCard';

const COACH_INTERVAL_MS = 4500;

function speakInstruction(text: string) {
  if (!text) return;
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.05;
      window.speechSynthesis.speak(utterance);
    }
    return;
  }
  Speech.stop();
  Speech.speak(text, { rate: 1.05 });
}

function stopSpeech() {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    return;
  }
  Speech.stop();
}

export default function LiveCameraScreen() {
  const { cardId } = useLocalSearchParams<{ cardId?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [isFocused, setIsFocused] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => {
        setIsFocused(false);
      };
    }, []),
  );

  const cameraRef = useRef<CameraView | null>(null);
  const webVideoRef = useRef<HTMLVideoElement | null>(null);
  const webStreamRef = useRef<MediaStream | null>(null);
  const isAnalyzingRef = useRef(false);
  const previousInstructionsRef = useRef<string[]>([]);

  const [webPermStatus, setWebPermStatus] = useState<'pending' | 'granted' | 'denied'>(
    Platform.OS === 'web' ? 'pending' : 'granted',
  );
  const [appState, setAppState] = useState<string>(AppState.currentState ?? 'active');
  const [facing, setFacing] = useState<CameraType>('back');
  const [isCoaching, setIsCoaching] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [analyzingFrame, setAnalyzingFrame] = useState(false);

  const [guidance, setGuidance] = useState<LiveGuidanceResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<PictureCard | null>(() =>
    getActiveReferenceCard(),
  );
  const [refOverlayExpanded, setRefOverlayExpanded] = useState(true);

  const [pickerVisible, setPickerVisible] = useState(false);
  const [availableCards, setAvailableCards] = useState<PictureCard[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);

  const [capturedModalUri, setCapturedModalUri] = useState<string | null>(null);
  const [capturingShutter, setCapturingShutter] = useState(false);

  const isPostCaptureOpen = capturedModalUri !== null;
  const shouldMountCamera = isFocused && appState === 'active' && !isPostCaptureOpen;

  // Track foreground/background AppState
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => {
      subscription.remove();
    };
  }, []);

  // Manage browser webcam MediaStream on Web when shouldMountCamera is true
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    let cancelled = false;

    function stopWebStream() {
      if (webStreamRef.current) {
        webStreamRef.current.getTracks().forEach((track) => track.stop());
        webStreamRef.current = null;
      }
      if (webVideoRef.current) {
        webVideoRef.current.srcObject = null;
      }
    }

    if (!shouldMountCamera) {
      stopWebStream();
      return;
    }

    async function startWebCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) setWebPermStatus('denied');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing === 'front' ? 'user' : 'environment' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        webStreamRef.current = stream;
        if (webVideoRef.current) {
          webVideoRef.current.srcObject = stream;
          await webVideoRef.current.play().catch(() => {});
        }
        setWebPermStatus('granted');
      } catch {
        if (!cancelled) setWebPermStatus('denied');
      }
    }

    startWebCamera();

    return () => {
      cancelled = true;
      stopWebStream();
    };
  }, [shouldMountCamera, facing]);

  function captureWebFrame(
    quality: number,
    maxWidth?: number,
  ): { dataUrl: string; base64: string } | null {
    const video = webVideoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      return null;
    }
    let targetW = video.videoWidth;
    let targetH = video.videoHeight;
    if (maxWidth && targetW > maxWidth) {
      const scale = maxWidth / targetW;
      targetW = maxWidth;
      targetH = Math.round(targetH * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',', 2)[1] ?? '';
    return { dataUrl, base64 };
  }

  // Sync from shared reference store on focus and load cardId route param if needed
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      const stored = getActiveReferenceCard();
      if (stored && (!cardId || stored.id === cardId)) {
        setSelectedCard(stored);
      }
      return () => {
        setIsFocused(false);
      };
    }, [cardId]),
  );

  // Load reference card when cardId route param is provided
  useEffect(() => {
    if (!cardId) return;
    const stored = getActiveReferenceCard();
    if (stored && stored.id === cardId) {
      setSelectedCard(stored);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const card = await fetchCardById(cardId);
        if (mounted) {
          setSelectedCard(card);
          setActiveReferenceCard(card);
        }
      } catch {
        // ignore invalid cardId
      }
    })();
    return () => {
      mounted = false;
    };
  }, [cardId]);

  const analyzeCurrentFrame = useCallback(async () => {
    if (isAnalyzingRef.current) {
      return;
    }
    if (Platform.OS !== 'web' && !cameraRef.current) {
      return;
    }

    isAnalyzingRef.current = true;
    setAnalyzingFrame(true);

    try {
      let frameBase64: string | undefined;

      if (Platform.OS === 'web') {
        const captured = captureWebFrame(0.7, 512);
        frameBase64 = captured?.base64;
      } else {
        const frame = await cameraRef.current?.takePictureAsync({
          quality: 0.35,
          base64: true,
          skipProcessing: true,
        });
        frameBase64 = frame?.base64;
      }

      if (!frameBase64) {
        return;
      }

      const res = await guideLiveFrame({
        frameBase64,
        cardId: selectedCard?.id,
        referenceCard: selectedCard
          ? buildReferenceCardPayload(selectedCard)
          : undefined,
        previousInstructions: previousInstructionsRef.current,
      });

      setGuidance(res);
      setApiError(null);
      previousInstructionsRef.current = [
        ...previousInstructionsRef.current.slice(-4),
        res.instruction,
      ];

      if (voiceEnabled && res.instruction) {
        speakInstruction(res.instruction);
      }
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Live AI coaching request failed.',
      );
    } finally {
      isAnalyzingRef.current = false;
      setAnalyzingFrame(false);
    }
  }, [selectedCard, voiceEnabled]);

  // 2800ms interval loop while AI Coach is active AND camera is mounted
  useEffect(() => {
    if (!isCoaching || !shouldMountCamera) {
      return;
    }

    analyzeCurrentFrame();
    const timer = setInterval(() => {
      analyzeCurrentFrame();
    }, COACH_INTERVAL_MS);

    return () => {
      clearInterval(timer);
      stopSpeech();
    };
  }, [isCoaching, shouldMountCamera, analyzeCurrentFrame]);

  // Immediately stop coaching & speech when screen blurs or app leaves foreground
  useEffect(() => {
    if (!isFocused || appState !== 'active') {
      setIsCoaching(false);
      isAnalyzingRef.current = false;
      setAnalyzingFrame(false);
      stopSpeech();
    }
  }, [isFocused, appState]);

  async function openCardPicker() {
    setPickerVisible(true);
    if (availableCards.length > 0) return;
    setLoadingCards(true);
    try {
      const cards = await fetchCards({ limit: 30 });
      setAvailableCards(cards);
    } catch {
      // ignore
    } finally {
      setLoadingCards(false);
    }
  }

  async function handleShutter() {
    if (capturingShutter) return;
    if (Platform.OS !== 'web' && !cameraRef.current) return;

    setCapturingShutter(true);
    try {
      let savedUri: string | undefined;

      if (Platform.OS === 'web') {
        const captured = captureWebFrame(0.92);
        savedUri = captured?.dataUrl;
      } else {
        const photo = await cameraRef.current?.takePictureAsync({
          quality: 0.9,
        });
        if (photo?.uri) {
          savedUri = photo.uri;
          try {
            const capturesDir = new Directory(Paths.document, 'photon-captures');
            if (!capturesDir.exists) {
              capturesDir.create({ intermediates: true });
            }
            const destFile = new File(capturesDir, `photon-${Date.now()}.jpg`);
            const srcFile = new File(photo.uri);
            srcFile.copy(destFile);
            savedUri = destFile.uri;
          } catch {
            // fall back to original temp URI
          }
        }
      }

      if (!savedUri) return;

      setIsCoaching(false);
      stopSpeech();
      setCapturedModalUri(savedUri);
    } catch (err) {
      Alert.alert(
        'Capture failed',
        err instanceof Error ? err.message : 'Unable to capture photo.',
      );
    } finally {
      setCapturingShutter(false);
    }
  }

  if (Platform.OS !== 'web' && !permission) {
    return (
      <SafeAreaView style={styles.permissionContainer}>
        <ActivityIndicator color="#F5A623" size="large" />
      </SafeAreaView>
    );
  }

  if (Platform.OS !== 'web' && !permission?.granted) {
    return (
      <SafeAreaView style={styles.permissionContainer}>
        <View style={styles.permissionCard}>
          <Ionicons name="camera-outline" size={44} color="#F5A623" />
          <Text style={styles.permissionTitle}>Camera Access Required</Text>
          <Text style={styles.permissionText}>
            PHOTON needs camera permission to give real-time framing, lighting, and pose coaching.
          </Text>
          <Pressable style={styles.permissionBtn} onPress={requestPermission}>
            <Text style={styles.permissionBtnText}>Grant Camera Permission</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (Platform.OS === 'web' && webPermStatus === 'denied') {
    return (
      <SafeAreaView style={styles.permissionContainer}>
        <View style={styles.permissionCard}>
          <Ionicons name="videocam-off-outline" size={44} color="#F5A623" />
          <Text style={styles.permissionTitle}>Webcam Access Blocked</Text>
          <Text style={styles.permissionText}>
            Allow camera access in your browser site settings, then reload or tap retry.
          </Text>
          <Pressable
            style={styles.permissionBtn}
            onPress={() => setWebPermStatus('pending')}
          >
            <Text style={styles.permissionBtnText}>Retry Webcam</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const poseSummary =
    selectedCard?.pose_details?.stance ||
    selectedCard?.pose_details?.framing ||
    selectedCard?.description ||
    'Match reference framing and angle';

  const statusColor =
    guidance?.status === 'capture_now'
      ? '#22C55E'
      : guidance?.status === 'good'
        ? '#38BDF8'
        : '#F5A623';

  return (
    <View style={styles.container}>
      {shouldMountCamera ? (
        Platform.OS === 'web' ? (
          <View style={styles.camera}>
            {createElement('video', {
              ref: webVideoRef,
              autoPlay: true,
              playsInline: true,
              muted: true,
              style: {
                width: '100%',
                height: '100%',
                objectFit: 'cover',
              },
            })}
          </View>
        ) : (
          <CameraView ref={cameraRef} style={styles.camera} facing={facing} />
        )
      ) : (
        <View style={styles.cameraPausedPlaceholder}>
          <Ionicons name="camera-outline" size={40} color="#475569" />
          <Text style={styles.cameraPausedText}>Camera paused</Text>
        </View>
      )}

      {/* Top HUD */}
      <SafeAreaView style={styles.topOverlay} edges={['top']} pointerEvents="box-none">
        <View style={styles.topBar}>
          <Pressable style={styles.modeChip} onPress={openCardPicker}>
            <Ionicons
              name={selectedCard ? 'image' : 'sparkles'}
              size={15}
              color="#F5A623"
            />
            <Text style={styles.modeChipText} numberOfLines={1}>
              {selectedCard ? selectedCard.title : 'General AI Coach'}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#94A3B8" />
          </Pressable>

          <View style={styles.topRightActions}>
            <Pressable
              style={[styles.iconBtn, voiceEnabled && styles.iconBtnActive]}
              onPress={() => {
                const next = !voiceEnabled;
                setVoiceEnabled(next);
                if (!next) stopSpeech();
              }}
            >
              <Ionicons
                name={voiceEnabled ? 'volume-high' : 'volume-mute'}
                size={20}
                color={voiceEnabled ? '#0B0C10' : '#F8FAFC'}
              />
            </Pressable>

            <Pressable
              style={styles.iconBtn}
              onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
            >
              <Ionicons name="camera-reverse-outline" size={20} color="#F8FAFC" />
            </Pressable>
          </View>
        </View>

        {/* Selected Picture Card Collapsible Reference Overlay */}
        {selectedCard ? (
          <View style={styles.refCardFloat}>
            <View style={styles.refHeaderRow}>
              <Image
                source={{ uri: selectedCard.reference_image_path }}
                style={styles.refThumb}
                contentFit="cover"
              />
              <View style={styles.refInfo}>
                <Text style={styles.refLabel}>RECREATING</Text>
                <Text style={styles.refTitleText} numberOfLines={1}>
                  {selectedCard.title}
                </Text>
              </View>
              <Pressable
                onPress={() => setRefOverlayExpanded((prev) => !prev)}
                hitSlop={8}
                style={styles.refClearBtn}
              >
                <Ionicons
                  name={refOverlayExpanded ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color="#94A3B8"
                />
              </Pressable>
            </View>

            {refOverlayExpanded ? (
              <View style={styles.refChecklistWrap}>
                {selectedCard.pose_details?.stance ? (
                  <Text style={styles.refChecklistItem} numberOfLines={1}>
                    • Pose: {String(selectedCard.pose_details.stance)}
                  </Text>
                ) : null}
                {selectedCard.pose_details?.head_angle ? (
                  <Text style={styles.refChecklistItem} numberOfLines={1}>
                    • Head: {String(selectedCard.pose_details.head_angle)}
                  </Text>
                ) : null}
                {selectedCard.pose_details?.framing ? (
                  <Text style={styles.refChecklistItem} numberOfLines={1}>
                    • Framing: {String(selectedCard.pose_details.framing)}
                  </Text>
                ) : null}
                {selectedCard.lighting_details?.key_light ? (
                  <Text style={styles.refChecklistItem} numberOfLines={1}>
                    • Light: {String(selectedCard.lighting_details.key_light)}
                  </Text>
                ) : null}
                <Pressable
                  onPress={() => {
                    setSelectedCard(null);
                    setActiveReferenceCard(null);
                    setGuidance(null);
                  }}
                  style={styles.clearRefBtn}
                >
                  <Ionicons name="close-circle-outline" size={14} color="#FCA5A5" />
                  <Text style={styles.clearRefText}>Clear Reference</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* API Error Alert Banner */}
        {apiError ? (
          <View style={styles.errorBanner}>
            <Ionicons name="alert-circle" size={16} color="#FCA5A5" />
            <Text style={styles.errorBannerText} numberOfLines={2}>
              {apiError}
            </Text>
            <Pressable onPress={() => setApiError(null)} hitSlop={8}>
              <Ionicons name="close" size={16} color="#FCA5A5" />
            </Pressable>
          </View>
        ) : null}

        {/* Floating Coaching HUD Banner */}
        {guidance ? (
          <View style={[styles.hudBanner, { borderColor: statusColor }]}>
            <View style={styles.hudHeader}>
              <View style={styles.hudBadgesRow}>
                {selectedCard ? (
                  <View style={styles.recreatingBadge}>
                    <Text style={styles.recreatingBadgeText} numberOfLines={1}>
                      RECREATING: {selectedCard.title}
                    </Text>
                  </View>
                ) : null}
                <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
                  <Text style={styles.statusBadgeText}>
                    {guidance.status.replace('_', ' ').toUpperCase()}
                  </Text>
                </View>
              </View>
              {analyzingFrame ? (
                <ActivityIndicator size="small" color="#F5A623" />
              ) : null}
            </View>
            <Text style={styles.hudInstruction}>{guidance.instruction}</Text>
            <Text style={styles.hudReason}>{guidance.reason}</Text>
            {guidance.next_check ? (
              <Text style={styles.hudNextCheck}>Next: {guidance.next_check}</Text>
            ) : null}
          </View>
        ) : null}
      </SafeAreaView>

      {/* Bottom Controls */}
      <SafeAreaView style={styles.bottomOverlay} edges={['bottom']} pointerEvents="box-none">
        <View style={styles.controlsRow}>
          {/* Start / Stop AI Coach */}
          <Pressable
            style={[
              styles.coachToggleBtn,
              isCoaching && styles.coachToggleBtnActive,
            ]}
            onPress={() => setIsCoaching((prev) => !prev)}
          >
            <Ionicons
              name={isCoaching ? 'stop-circle' : 'play-circle'}
              size={20}
              color={isCoaching ? '#0B0C10' : '#F5A623'}
            />
            <Text
              style={[
                styles.coachToggleText,
                isCoaching && styles.coachToggleTextActive,
              ]}
            >
              {isCoaching ? 'Stop Coach' : 'Start Coach'}
            </Text>
          </Pressable>

          {/* Shutter Button */}
          <Pressable
            style={({ pressed }) => [
              styles.shutterOuter,
              pressed && styles.shutterPressed,
            ]}
            onPress={handleShutter}
            disabled={capturingShutter}
          >
            <View style={styles.shutterInner} />
          </Pressable>

          {/* Manual Check Now */}
          <Pressable
            style={[styles.checkNowBtn, analyzingFrame && styles.btnDisabled]}
            onPress={analyzeCurrentFrame}
            disabled={analyzingFrame}
          >
            {analyzingFrame ? (
              <ActivityIndicator size="small" color="#38BDF8" />
            ) : (
              <Ionicons name="scan-outline" size={18} color="#38BDF8" />
            )}
            <Text style={styles.checkNowText}>Check Now</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      {/* Picture Card Picker Modal */}
      <Modal
        visible={pickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Choose Coaching Target</Text>
              <Pressable onPress={() => setPickerVisible(false)}>
                <Ionicons name="close" size={24} color="#F8FAFC" />
              </Pressable>
            </View>

            <Pressable
              style={[
                styles.generalModeRow,
                !selectedCard && styles.generalModeRowActive,
              ]}
              onPress={() => {
                setSelectedCard(null);
                setActiveReferenceCard(null);
                setPickerVisible(false);
              }}
            >
              <Ionicons name="sparkles" size={18} color="#F5A623" />
              <Text style={styles.generalModeText}>General AI Coach (No Card)</Text>
            </Pressable>

            {loadingCards ? (
              <ActivityIndicator color="#F5A623" style={styles.modalLoader} />
            ) : (
              <FlatList
                data={availableCards}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.modalList}
                renderItem={({ item }) => (
                  <Pressable
                    style={[
                      styles.modalCardRow,
                      selectedCard?.id === item.id && styles.modalCardRowActive,
                    ]}
                    onPress={() => {
                      setSelectedCard(item);
                      setActiveReferenceCard(item);
                      setPickerVisible(false);
                    }}
                  >
                    <Image
                      source={{ uri: item.reference_image_path }}
                      style={styles.modalCardThumb}
                      contentFit="cover"
                    />
                    <View style={styles.modalCardInfo}>
                      <Text style={styles.modalCardTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.modalCardCategory}>{item.category}</Text>
                    </View>
                  </Pressable>
                )}
              />
            )}
          </View>
        </View>
      </Modal>

      <CapturedPhotoModal
        visible={isPostCaptureOpen}
        imageUri={capturedModalUri}
        sourceType="live"
        defaultTitle={selectedCard ? `${selectedCard.title} Shot` : 'Live Camera Shot'}
        defaultCategory={selectedCard?.category ?? 'Cinematic portraits'}
        onClose={() => setCapturedModalUri(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  camera: StyleSheet.absoluteFill,
  cameraPausedPlaceholder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#0B0C10',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cameraPausedText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  permissionContainer: {
    flex: 1,
    backgroundColor: '#0B0C10',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  permissionCard: {
    width: '100%',
    backgroundColor: '#14161D',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#232634',
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  permissionTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
  },
  permissionText: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  permissionBtn: {
    marginTop: 6,
    backgroundColor: '#F5A623',
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 12,
  },
  permissionBtnText: {
    color: '#0B0C10',
    fontSize: 14,
    fontWeight: '800',
  },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 14,
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    gap: 10,
  },
  modeChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 12, 16, 0.78)',
    borderWidth: 1,
    borderColor: '#232634',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
  },
  modeChipText: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  topRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(11, 12, 16, 0.78)',
    borderWidth: 1,
    borderColor: '#232634',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: '#F5A623',
    borderColor: '#F5A623',
  },
  refCardFloat: {
    backgroundColor: 'rgba(11, 12, 16, 0.86)',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 14,
    padding: 10,
    gap: 8,
  },
  refHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  refThumb: {
    width: 44,
    height: 52,
    borderRadius: 8,
    backgroundColor: '#1C202B',
  },
  refInfo: {
    flex: 1,
    gap: 2,
  },
  refLabel: {
    color: '#F5A623',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  refTitleText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  refChecklistWrap: {
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#232634',
  },
  refChecklistItem: {
    color: '#CBD5E1',
    fontSize: 12,
  },
  clearRefBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
  },
  clearRefText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '700',
  },
  refClearBtn: {
    padding: 4,
  },
  hudBanner: {
    backgroundColor: 'rgba(11, 12, 16, 0.88)',
    borderWidth: 1.5,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  hudHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  hudBadgesRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  recreatingBadge: {
    backgroundColor: 'rgba(245, 166, 35, 0.18)',
    borderWidth: 1,
    borderColor: '#F5A623',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    maxWidth: '72%',
  },
  recreatingBadgeText: {
    color: '#F5A623',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: {
    color: '#0B0C10',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  hudInstruction: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  hudReason: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
  },
  hudNextCheck: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(127, 29, 29, 0.9)',
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorBannerText: {
    flex: 1,
    color: '#FEE2E2',
    fontSize: 12,
    fontWeight: '600',
  },
  bottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingBottom: 18,
    gap: 14,
  },
  previewToast: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(11, 12, 16, 0.88)',
    borderWidth: 1,
    borderColor: '#22C55E',
    padding: 6,
    paddingRight: 12,
    borderRadius: 999,
  },
  previewToastImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  previewToastText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  coachToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 12, 16, 0.82)',
    borderWidth: 1,
    borderColor: '#F5A623',
    paddingVertical: 12,
    borderRadius: 14,
  },
  coachToggleBtnActive: {
    backgroundColor: '#F5A623',
  },
  coachToggleText: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '700',
  },
  coachToggleTextActive: {
    color: '#0B0C10',
  },
  shutterOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  shutterPressed: {
    transform: [{ scale: 0.94 }],
  },
  shutterInner: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#F8FAFC',
  },
  checkNowBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 12, 16, 0.82)',
    borderWidth: 1,
    borderColor: '#38BDF8',
    paddingVertical: 12,
    borderRadius: 14,
  },
  checkNowText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.55,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#14161D',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderColor: '#232634',
    maxHeight: '75%',
    padding: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
  },
  generalModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
  },
  generalModeRowActive: {
    borderColor: '#F5A623',
  },
  generalModeText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  modalLoader: {
    marginVertical: 24,
  },
  modalList: {
    gap: 8,
    paddingBottom: 24,
  },
  modalCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    borderRadius: 12,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
  },
  modalCardRowActive: {
    borderColor: '#F5A623',
  },
  modalCardThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: '#1C202B',
  },
  modalCardInfo: {
    flex: 1,
    gap: 2,
  },
  modalCardTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  modalCardCategory: {
    color: '#94A3B8',
    fontSize: 12,
  },
});
