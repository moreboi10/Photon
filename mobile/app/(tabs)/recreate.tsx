import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CapturedPhotoModal } from '@/components/CapturedPhotoModal';
import { SendToContactModal } from '@/components/SendToContactModal';
import { analysePhoto, createCard, refinePhoto } from '@/services/api';
import type {
  AlternativeStyle,
  PhotoAnalysisResponse,
  PictureCard,
  RefinedPhotoResponse,
} from '@/types/pictureCard';

const PHOTOGRAPHY_GOALS = [
  'Cinematic Portrait',
  'LinkedIn Professional',
  'Golden Hour',
  'Instagram Aesthetic',
  'Editorial',
];

const GOAL_TO_CATEGORY: Record<string, string> = {
  'Cinematic Portrait': 'Cinematic portraits',
  'LinkedIn Professional': 'Professional LinkedIn',
  'Golden Hour': 'Golden-hour',
  'Instagram Aesthetic': 'Editorial',
  Editorial: 'Editorial',
};

interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export default function RecreateScreen() {
  const router = useRouter();
  const { imageUri: routeImageUri } = useLocalSearchParams<{ imageUri?: string }>();

  const [imageUri, setImageUri] = useState<string | null>(null);
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [selectedGoal, setSelectedGoal] = useState<string>(PHOTOGRAPHY_GOALS[0]);
  const [analysing, setAnalysing] = useState(false);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [serverImagePath, setServerImagePath] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<PhotoAnalysisResponse | null>(null);

  const [selectedStyle, setSelectedStyle] = useState<AlternativeStyle | null>(null);
  const [refinement, setRefinement] = useState<RefinedPhotoResponse | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [refining, setRefining] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatEntry[]>([]);

  const [cardTitle, setCardTitle] = useState('');
  const [savingVisibility, setSavingVisibility] = useState<'private' | 'public' | null>(
    null,
  );
  const [savedCard, setSavedCard] = useState<PictureCard | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [sendModalVisible, setSendModalVisible] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  async function pickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Please allow photo library access to pick an image.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      resetAnalysisState(result.assets[0].uri);
    }
  }

  async function snapWithCamera() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Please allow camera access to take a photo.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      resetAnalysisState(result.assets[0].uri);
    }
  }

  function resetAnalysisState(uri: string) {
    setImageUri(uri);
    setSessionId(null);
    setServerImagePath(null);
    setAnalysis(null);
    setSelectedStyle(null);
    setRefinement(null);
    setChatHistory([]);
    setCardTitle('');
    setSavedCard(null);
    setSaveToast(null);
    setApiError(null);
  }

  useEffect(() => {
    if (routeImageUri) {
      resetAnalysisState(routeImageUri);
    }
  }, [routeImageUri]);

  async function handleAnalyse() {
    if (!imageUri || analysing) return;
    setAnalysing(true);
    setApiError(null);
    try {
      const res = await analysePhoto(imageUri, selectedGoal);
      setSessionId(res.session_id);
      setServerImagePath(res.image_path ?? null);
      setAnalysis(res.analysis);
      setSelectedStyle(null);
      setRefinement(null);
      setChatHistory([]);
      setCardTitle(`${selectedGoal} Recipe`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyse this photo.';
      setApiError(msg);
      Alert.alert('Analysis failed', msg);
    } finally {
      setAnalysing(false);
    }
  }

  function applyRefinementToAnalysis(ref: RefinedPhotoResponse) {
    setRefinement(ref);
    setAnalysis((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        summary: ref.reply || prev.summary,
        lighting: {
          ...prev.lighting,
          fix: ref.lighting_adjustments?.[0] || prev.lighting.fix,
        },
        pose_guide: {
          ...prev.pose_guide,
          steps:
            ref.pose_adjustments?.length > 0
              ? ref.pose_adjustments
              : prev.pose_guide.steps,
        },
        camera_metrics: {
          ...prev.camera_metrics,
          angle_framing:
            ref.camera_adjustments?.[0] || prev.camera_metrics.angle_framing,
        },
        ai_instructions:
          ref.updated_instructions?.length > 0
            ? ref.updated_instructions
            : prev.ai_instructions,
      };
    });
  }

  async function handleSelectStyle(style: AlternativeStyle) {
    setSelectedStyle(style);
    setCardTitle(`${style.name} (${selectedGoal})`);
    if (!analysis) return;

    setRefining(true);
    setApiError(null);
    try {
      const res = await refinePhoto({
        sessionId: sessionId ?? undefined,
        context: analysis as unknown as Record<string, unknown>,
        selectedStyle: style.name,
        message: `Adapt the shooting recipe to the "${style.name}" style (${style.mood}).`,
      });
      applyRefinementToAnalysis(res.refinement);
      setChatHistory((prev) => [
        ...prev,
        {
          id: `${Date.now()}-sys`,
          role: 'assistant',
          text: res.refinement.reply,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not apply alternative style.';
      setApiError(msg);
      Alert.alert('Style update failed', msg);
    } finally {
      setRefining(false);
    }
  }

  async function handleSendChat() {
    const trimmed = chatInput.trim();
    if (!trimmed || !analysis || refining) return;

    const userMsg: ChatEntry = {
      id: `${Date.now()}-user`,
      role: 'user',
      text: trimmed,
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setChatInput('');
    setRefining(true);
    setApiError(null);

    try {
      const res = await refinePhoto({
        sessionId: sessionId ?? undefined,
        context: analysis as unknown as Record<string, unknown>,
        selectedStyle: selectedStyle?.name,
        message: trimmed,
      });
      applyRefinementToAnalysis(res.refinement);
      setChatHistory((prev) => [
        ...prev,
        {
          id: `${Date.now()}-ai`,
          role: 'assistant',
          text: res.refinement.reply,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not refine instructions.';
      setApiError(msg);
      Alert.alert('Refinement failed', msg);
    } finally {
      setRefining(false);
    }
  }

  async function handlePersistCard(visibility: 'private' | 'public') {
    if (!analysis || !imageUri || savingVisibility) return;
    setSavingVisibility(visibility);
    setApiError(null);
    setSaveToast(null);

    const activeInstructions =
      refinement?.updated_instructions?.length
        ? refinement.updated_instructions
        : analysis.ai_instructions;

    const styleDetails = selectedStyle
      ? {
          mood: selectedStyle.mood,
          color_palette: selectedStyle.color_palette,
          selected_style: selectedStyle.name,
          description: selectedStyle.description,
        }
      : {
          mood: selectedGoal,
          selected_style: refinement?.selected_style ?? selectedGoal,
        };

    try {
      const created = await createCard({
        title: cardTitle.trim() || `${selectedStyle?.name ?? selectedGoal} Recipe`,
        description: analysis.summary,
        source_type: 'recreate',
        category: GOAL_TO_CATEGORY[selectedGoal] ?? 'Cinematic portraits',
        reference_image_path: serverImagePath ?? imageUri,
        pose_details: {
          summary: analysis.pose_guide.summary,
          steps: analysis.pose_guide.steps.join(' • '),
          ...(refinement?.pose_adjustments?.length
            ? { adjustments: refinement.pose_adjustments.join(' • ') }
            : {}),
        },
        camera_settings: {
          ...analysis.camera_metrics,
          ...(refinement?.camera_adjustments?.length
            ? { adjustments: refinement.camera_adjustments.join(' • ') }
            : {}),
        },
        lighting_details: {
          current: analysis.lighting.current,
          fix: analysis.lighting.fix,
          ...(refinement?.lighting_adjustments?.length
            ? { adjustments: refinement.lighting_adjustments.join(' • ') }
            : {}),
        },
        style_details: styleDetails,
        ai_instructions: {
          steps: activeInstructions,
        },
        visibility,
        is_featured: false,
      });

      setSavedCard(created);
      const toastMsg =
        visibility === 'public'
          ? `Published "${created.title}" to Public!`
          : `Saved "${created.title}" privately!`;
      setSaveToast(toastMsg);

      if (Platform.OS !== 'web') {
        Alert.alert(
          visibility === 'public' ? 'Published to Public' : 'Saved Privately',
          `"${created.title}" is now in My Collection.`,
          [
            {
              text: 'View Card',
              onPress: () => router.push(`/card/${created.id}`),
            },
            {
              text: 'My Collection',
              onPress: () => router.push('/(tabs)/collection'),
            },
            { text: 'Stay Here', style: 'cancel' },
          ],
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save Picture Card.';
      setApiError(msg);
      Alert.alert('Save failed', msg);
    } finally {
      setSavingVisibility(null);
    }
  }

  async function handleShareAction() {
    if (savedCard) {
      setSendModalVisible(true);
      return;
    }
    if (!analysis) return;
    try {
      await Share.share({
        title: cardTitle.trim() || `${selectedGoal} Recipe`,
        message: `${cardTitle.trim() || selectedGoal} — ${analysis.pose_guide.summary}\n• ${analysis.pose_guide.steps.join('\n• ')}`,
      });
    } catch {
      // cancelled
    }
  }

  const activeInstructions =
    refinement?.updated_instructions?.length
      ? refinement.updated_instructions
      : analysis?.ai_instructions ?? [];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Text style={styles.title}>Recreate & Repose</Text>
            <Text style={styles.subtitle}>
              Analyse a reference or personal shot, refine it via chat, then save only when ready.
            </Text>
          </View>

          {/* Image Picker Controls */}
          <View style={styles.pickerRow}>
            <Pressable
              style={({ pressed }) => [styles.pickerBtn, pressed && styles.pressed]}
              onPress={pickFromGallery}
            >
              <Ionicons name="images-outline" size={20} color="#F5A623" />
              <Text style={styles.pickerBtnText}>Choose Photo</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.pickerBtn, pressed && styles.pressed]}
              onPress={snapWithCamera}
            >
              <Ionicons name="camera-outline" size={20} color="#38BDF8" />
              <Text style={styles.pickerBtnText}>Snap Photo</Text>
            </Pressable>
          </View>

          {imageUri ? (
            <Pressable
              style={styles.previewWrap}
              onPress={() => setActionModalVisible(true)}
            >
              <Image source={{ uri: imageUri }} style={styles.previewImage} contentFit="cover" />
              <View style={styles.previewActionBadge}>
                <Ionicons name="ellipsis-horizontal" size={14} color="#F8FAFC" />
                <Text style={styles.previewActionText}>Photo Actions</Text>
              </View>
            </Pressable>
          ) : (
            <View style={styles.emptyPreview}>
              <Ionicons name="sparkles-outline" size={34} color="#64748B" />
              <Text style={styles.emptyPreviewText}>
                Pick or snap a photo to unlock AI pose, lighting, and camera coaching.
              </Text>
            </View>
          )}

          {/* Goal Chips */}
          <Text style={styles.sectionLabel}>Photography Goal</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.goalsScroll}
          >
            {PHOTOGRAPHY_GOALS.map((goal) => {
              const active = goal === selectedGoal;
              return (
                <Pressable
                  key={goal}
                  onPress={() => setSelectedGoal(goal)}
                  style={[styles.goalChip, active && styles.goalChipActive]}
                >
                  <Text style={[styles.goalChipText, active && styles.goalChipTextActive]}>
                    {goal}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            style={({ pressed }) => [
              styles.analyseBtn,
              (!imageUri || analysing) && styles.btnDisabled,
              pressed && styles.pressed,
            ]}
            disabled={!imageUri || analysing}
            onPress={handleAnalyse}
          >
            {analysing ? (
              <>
                <ActivityIndicator color="#0B0C10" size="small" />
                <Text style={styles.analyseBtnText}>Analysing with Gemini...</Text>
              </>
            ) : (
              <>
                <Ionicons name="sparkles" size={18} color="#0B0C10" />
                <Text style={styles.analyseBtnText}>
                  {analysis ? 'Re-analyse Photo' : 'Analyse Photo'}
                </Text>
              </>
            )}
          </Pressable>

          {/* API Error Banner */}
          {apiError ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={18} color="#FCA5A5" />
              <Text style={styles.errorBannerText}>{apiError}</Text>
              <Pressable onPress={() => setApiError(null)} hitSlop={8}>
                <Ionicons name="close" size={16} color="#FCA5A5" />
              </Pressable>
            </View>
          ) : null}

          {/* Analysis Results */}
          {analysis ? (
            <View style={styles.resultsWrap}>
              {/* Compact 2x2 Camera Settings Grid */}
              <View style={styles.breakdownCard}>
                <Text style={styles.cardHeader}>
                  Camera Settings
                  {selectedStyle ? ` • ${selectedStyle.name}` : ''}
                </Text>

                <View style={styles.metricsGrid}>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricTileLabel}>ISO</Text>
                    <Text style={styles.metricTileValue} numberOfLines={2}>
                      {analysis.camera_metrics.iso}
                    </Text>
                  </View>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricTileLabel}>BRIGHTNESS</Text>
                    <Text style={styles.metricTileValue} numberOfLines={2}>
                      {analysis.camera_metrics.brightness}
                    </Text>
                  </View>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricTileLabel}>CONTRAST</Text>
                    <Text style={styles.metricTileValue} numberOfLines={2}>
                      {analysis.camera_metrics.contrast}
                    </Text>
                  </View>
                  <View style={styles.metricTile}>
                    <Text style={styles.metricTileLabel}>FOCUS</Text>
                    <Text style={styles.metricTileValue} numberOfLines={2}>
                      {analysis.camera_metrics.focus}
                    </Text>
                  </View>
                </View>

                <View style={styles.compactRow}>
                  <Ionicons name="crop-outline" size={16} color="#22C55E" />
                  <Text style={styles.compactLabel}>Framing</Text>
                  <Text style={styles.compactValue}>
                    {analysis.camera_metrics.angle_framing}
                  </Text>
                </View>

                <View style={styles.compactRow}>
                  <Ionicons name="sunny-outline" size={16} color="#F5A623" />
                  <Text style={styles.compactLabel}>Light</Text>
                  <Text style={styles.compactValue}>
                    {analysis.lighting.current} Fix: {analysis.lighting.fix}
                  </Text>
                </View>
              </View>

              {/* Numbered Precise Pose Checklist */}
              <View style={styles.breakdownCard}>
                <Text style={styles.cardHeader}>Precise Pose Checklist</Text>
                <Text style={styles.poseSummary}>{analysis.pose_guide.summary}</Text>
                <View style={styles.poseStepsList}>
                  {analysis.pose_guide.steps.map((step, i) => (
                    <View key={`pose-step-${i}`} style={styles.poseStepRow}>
                      <View style={styles.poseStepBadge}>
                        <Text style={styles.poseStepNum}>{i + 1}</Text>
                      </View>
                      <Text style={styles.poseStepText}>{step}</Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* 3 Simple Style Chips */}
              <Text style={styles.sectionLabel}>Try a Style</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.goalsScroll}
              >
                {analysis.alternativeStyles.map((style) => {
                  const isSelected = selectedStyle?.name === style.name;
                  return (
                    <Pressable
                      key={style.name}
                      onPress={() => handleSelectStyle(style)}
                      style={[
                        styles.goalChip,
                        isSelected && styles.goalChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.goalChipText,
                          isSelected && styles.goalChipTextActive,
                        ]}
                      >
                        {style.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Chat to Improve */}
              <View style={styles.chatCard}>
                <Text style={styles.cardHeader}>Chat to Improve</Text>
                {chatHistory.length > 0 ? (
                  <View style={styles.chatMessages}>
                    {chatHistory.map((msg) => (
                      <View
                        key={msg.id}
                        style={[
                          styles.chatBubble,
                          msg.role === 'user' ? styles.userBubble : styles.aiBubble,
                        ]}
                      >
                        <Text
                          style={
                            msg.role === 'user'
                              ? styles.userBubbleText
                              : styles.aiBubbleText
                          }
                        >
                          {msg.text}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.chatHint}>
                    Ask for tweaks like "Make it more moody without changing my pose".
                  </Text>
                )}

                <View style={styles.chatInputRow}>
                  <TextInput
                    style={styles.chatInput}
                    value={chatInput}
                    onChangeText={setChatInput}
                    placeholder="Make it more moody without changing my pose..."
                    placeholderTextColor="#64748B"
                    returnKeyType="send"
                    onSubmitEditing={handleSendChat}
                  />
                  <Pressable
                    style={[
                      styles.sendBtn,
                      (!chatInput.trim() || refining) && styles.btnDisabled,
                    ]}
                    disabled={!chatInput.trim() || refining}
                    onPress={handleSendChat}
                  >
                    {refining ? (
                      <ActivityIndicator color="#0B0C10" size="small" />
                    ) : (
                      <Ionicons name="send" size={16} color="#0B0C10" />
                    )}
                  </Pressable>
                </View>
              </View>

              {/* Explicit Save / Publish Controls */}
              <View style={styles.persistCard}>
                <Text style={styles.cardHeader}>Save Picture Card</Text>
                <Text style={styles.persistHint}>
                  Analyses are drafts only until you explicitly save or publish.
                </Text>
                <TextInput
                  style={styles.titleInput}
                  value={cardTitle}
                  onChangeText={setCardTitle}
                  placeholder="Name this Picture Card..."
                  placeholderTextColor="#64748B"
                />

                {saveToast ? (
                  <View style={styles.saveToastBanner}>
                    <Ionicons name="checkmark-circle" size={18} color="#22C55E" />
                    <Text style={styles.saveToastText}>{saveToast}</Text>
                    <Pressable onPress={() => router.push('/(tabs)/collection')}>
                      <Text style={styles.saveToastLink}>View</Text>
                    </Pressable>
                  </View>
                ) : null}

                <View style={styles.persistRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.savePrivateBtn,
                      savingVisibility !== null && styles.btnDisabled,
                      pressed && styles.pressed,
                    ]}
                    disabled={savingVisibility !== null}
                    onPress={() => handlePersistCard('private')}
                  >
                    {savingVisibility === 'private' ? (
                      <ActivityIndicator color="#F8FAFC" size="small" />
                    ) : (
                      <>
                        <Ionicons name="lock-closed-outline" size={16} color="#F8FAFC" />
                        <Text style={styles.savePrivateText}>Save Privately</Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.publishBtn,
                      savingVisibility !== null && styles.btnDisabled,
                      pressed && styles.pressed,
                    ]}
                    disabled={savingVisibility !== null}
                    onPress={() => handlePersistCard('public')}
                  >
                    {savingVisibility === 'public' ? (
                      <ActivityIndicator color="#0B0C10" size="small" />
                    ) : (
                      <>
                        <Ionicons name="globe-outline" size={16} color="#0B0C10" />
                        <Text style={styles.publishText}>Publish to Public</Text>
                      </>
                    )}
                  </Pressable>
                </View>

                <Pressable
                  style={({ pressed }) => [styles.shareCardBtn, pressed && styles.pressed]}
                  onPress={handleShareAction}
                >
                  <Ionicons name="paper-plane-outline" size={16} color="#38BDF8" />
                  <Text style={styles.shareCardText}>
                    {savedCard ? 'Share to Contacts' : 'Share Recipe'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <CapturedPhotoModal
        visible={actionModalVisible}
        imageUri={imageUri}
        sourceType="recreate"
        defaultTitle={`${selectedGoal} Photo`}
        defaultCategory={GOAL_TO_CATEGORY[selectedGoal] ?? 'Cinematic portraits'}
        onClose={() => setActionModalVisible(false)}
      />

      <SendToContactModal
        visible={sendModalVisible}
        card={savedCard}
        onClose={() => setSendModalVisible(false)}
      />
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
    paddingBottom: 40,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 4,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  pickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    paddingVertical: 13,
    borderRadius: 14,
  },
  pickerBtnText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  previewWrap: {
    marginHorizontal: 16,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#232634',
    marginBottom: 16,
  },
  previewImage: {
    width: '100%',
    height: 280,
    backgroundColor: '#14161D',
  },
  previewActionBadge: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 12, 16, 0.8)',
    borderWidth: 1,
    borderColor: '#232634',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  previewActionText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  emptyPreview: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 28,
    borderRadius: 18,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    borderStyle: 'dashed',
    alignItems: 'center',
    gap: 10,
  },
  emptyPreviewText: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  sectionLabel: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  goalsScroll: {
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 14,
  },
  goalChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
  },
  goalChipActive: {
    backgroundColor: '#F5A623',
    borderColor: '#F5A623',
  },
  goalChipText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600',
  },
  goalChipTextActive: {
    color: '#0B0C10',
    fontWeight: '700',
  },
  analyseBtn: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F5A623',
    paddingVertical: 14,
    borderRadius: 14,
    marginBottom: 18,
  },
  analyseBtnText: {
    color: '#0B0C10',
    fontSize: 15,
    fontWeight: '800',
  },
  btnDisabled: {
    opacity: 0.45,
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(127, 29, 29, 0.85)',
    borderWidth: 1,
    borderColor: '#EF4444',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    color: '#FEE2E2',
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
  },
  resultsWrap: {
    gap: 14,
  },
  summaryCard: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 6,
  },
  summaryTitle: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  summaryText: {
    color: '#E2E8F0',
    fontSize: 14,
    lineHeight: 20,
  },
  breakdownCard: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 12,
  },
  cardHeader: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: '#1F2430',
  },
  compactLabel: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
    width: 58,
  },
  compactValue: {
    flex: 1,
    color: '#F8FAFC',
    fontSize: 13,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metricTile: {
    width: '48%',
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    padding: 10,
    gap: 3,
  },
  metricTileLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  metricTileValue: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  poseSummary: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '600',
  },
  poseStepsList: {
    gap: 8,
  },
  poseStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  poseStepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(245, 166, 35, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  poseStepNum: {
    color: '#F5A623',
    fontSize: 12,
    fontWeight: '800',
  },
  poseStepText: {
    flex: 1,
    color: '#E2E8F0',
    fontSize: 13,
    lineHeight: 19,
  },
  saveToastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(22, 101, 52, 0.35)',
    borderWidth: 1,
    borderColor: '#22C55E',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  saveToastText: {
    flex: 1,
    color: '#DCFCE7',
    fontSize: 13,
    fontWeight: '600',
  },
  saveToastLink: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '800',
  },
  shareCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    paddingVertical: 12,
    borderRadius: 12,
  },
  shareCardText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  metricBlock: {
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#1F2430',
  },
  metricTitle: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metricLine: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 19,
  },
  refinedLine: {
    color: '#F5A623',
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
  },
  stepLine: {
    color: '#E2E8F0',
    fontSize: 13,
    lineHeight: 19,
  },
  stylesScroll: {
    paddingHorizontal: 16,
    gap: 12,
  },
  altStyleCard: {
    width: 240,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 6,
  },
  altStyleCardActive: {
    borderColor: '#F5A623',
    backgroundColor: '#191B24',
  },
  altStyleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  altStyleName: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
  },
  altStyleMood: {
    color: '#F5A623',
    fontSize: 12,
    fontWeight: '600',
  },
  altStyleDesc: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 17,
  },
  altStyleTweak: {
    color: '#94A3B8',
    fontSize: 11,
    lineHeight: 16,
  },
  chatCard: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 10,
  },
  chatHint: {
    color: '#94A3B8',
    fontSize: 13,
  },
  chatMessages: {
    gap: 8,
  },
  chatBubble: {
    padding: 10,
    borderRadius: 12,
    maxWidth: '90%',
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#F5A623',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#1C202B',
  },
  userBubbleText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '600',
  },
  aiBubbleText: {
    color: '#E2E8F0',
    fontSize: 13,
    lineHeight: 18,
  },
  chatInputRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F5A623',
    alignItems: 'center',
    justifyContent: 'center',
  },
  persistCard: {
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 10,
  },
  persistHint: {
    color: '#94A3B8',
    fontSize: 12,
  },
  titleInput: {
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 14,
  },
  persistRow: {
    flexDirection: 'row',
    gap: 10,
  },
  savePrivateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#2E3446',
    paddingVertical: 13,
    borderRadius: 12,
  },
  savePrivateText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
  },
  publishBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F5A623',
    paddingVertical: 13,
    borderRadius: 12,
  },
  publishText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '700',
  },
});
