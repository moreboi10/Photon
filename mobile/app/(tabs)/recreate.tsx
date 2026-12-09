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
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CapturedPhotoModal } from '@/components/CapturedPhotoModal';
import { analysePhoto, createCard, refinePhoto } from '@/services/api';
import type {
  AlternativeStyle,
  PhotoAnalysisResponse,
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
      setRefinement(res.refinement);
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
      setRefinement(res.refinement);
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
          ...analysis.pose,
          ...(refinement?.pose_adjustments?.length
            ? { adjustments: refinement.pose_adjustments.join(' • ') }
            : {}),
        },
        camera_settings: {
          ...analysis.camera,
          framing: analysis.composition.framing,
          aspect_ratio: analysis.composition.aspect_ratio,
          ...(refinement?.camera_adjustments?.length
            ? { adjustments: refinement.camera_adjustments.join(' • ') }
            : {}),
        },
        lighting_details: {
          ...analysis.lighting,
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

      Alert.alert(
        visibility === 'public' ? 'Published to Explore' : 'Saved Privately',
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
    } catch (err) {
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Could not save Picture Card.',
      );
    } finally {
      setSavingVisibility(null);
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
              <View style={styles.summaryCard}>
                <Text style={styles.summaryTitle}>AI Director Summary</Text>
                <Text style={styles.summaryText}>{analysis.summary}</Text>
              </View>

              {/* Live Picture Card Recipe Breakdown */}
              <View style={styles.breakdownCard}>
                <Text style={styles.cardHeader}>
                  Live Recipe Preview
                  {selectedStyle ? ` • ${selectedStyle.name}` : ''}
                </Text>

                <View style={styles.metricBlock}>
                  <Text style={styles.metricTitle}>Lighting</Text>
                  <Text style={styles.metricLine}>
                    Key: {analysis.lighting.key_light}
                  </Text>
                  {analysis.lighting.fill_light ? (
                    <Text style={styles.metricLine}>
                      Fill: {analysis.lighting.fill_light}
                    </Text>
                  ) : null}
                  {analysis.lighting.rim_light ? (
                    <Text style={styles.metricLine}>
                      Rim: {analysis.lighting.rim_light}
                    </Text>
                  ) : null}
                  <Text style={styles.metricLine}>
                    Contrast: {analysis.lighting.contrast_ratio}
                  </Text>
                  {analysis.lighting.notes ? (
                    <Text style={styles.metricLine}>{analysis.lighting.notes}</Text>
                  ) : null}
                  {refinement?.lighting_adjustments?.map((adj, idx) => (
                    <Text key={`l-${idx}`} style={styles.refinedLine}>
                      + {adj}
                    </Text>
                  ))}
                </View>

                <View style={styles.metricBlock}>
                  <Text style={styles.metricTitle}>Composition</Text>
                  <Text style={styles.metricLine}>
                    {analysis.composition.framing} ({analysis.composition.aspect_ratio})
                  </Text>
                  <Text style={styles.metricLine}>
                    Focal Point: {analysis.composition.focal_point}
                  </Text>
                  <Text style={styles.metricLine}>
                    {analysis.composition.rule_of_thirds}
                  </Text>
                  <Text style={styles.metricLine}>
                    Background: {analysis.composition.background_notes}
                  </Text>
                </View>

                <View style={styles.metricBlock}>
                  <Text style={styles.metricTitle}>Pose</Text>
                  <Text style={styles.metricLine}>{analysis.pose.stance}</Text>
                  <Text style={styles.metricLine}>
                    Head & Gaze: {analysis.pose.head_angle} — {analysis.pose.gaze}
                  </Text>
                  {analysis.pose.hands ? (
                    <Text style={styles.metricLine}>Hands: {analysis.pose.hands}</Text>
                  ) : null}
                  {analysis.pose.expression ? (
                    <Text style={styles.metricLine}>
                      Expression: {analysis.pose.expression}
                    </Text>
                  ) : null}
                  {refinement?.pose_adjustments?.map((adj, idx) => (
                    <Text key={`p-${idx}`} style={styles.refinedLine}>
                      + {adj}
                    </Text>
                  ))}
                </View>

                <View style={styles.metricBlock}>
                  <Text style={styles.metricTitle}>Camera</Text>
                  <Text style={styles.metricLine}>
                    {analysis.camera.focal_length_mm}mm • {analysis.camera.aperture} •{' '}
                    {analysis.camera.shutter_speed} • ISO {analysis.camera.iso}
                  </Text>
                  {analysis.camera.white_balance ? (
                    <Text style={styles.metricLine}>
                      White Balance: {analysis.camera.white_balance}
                    </Text>
                  ) : null}
                  {refinement?.camera_adjustments?.map((adj, idx) => (
                    <Text key={`c-${idx}`} style={styles.refinedLine}>
                      + {adj}
                    </Text>
                  ))}
                </View>

                <View style={styles.metricBlock}>
                  <Text style={styles.metricTitle}>Step-by-Step Instructions</Text>
                  {activeInstructions.map((step, i) => (
                    <Text key={`step-${i}`} style={styles.stepLine}>
                      {i + 1}. {step}
                    </Text>
                  ))}
                </View>
              </View>

              {/* 3 Selectable Alternative Style Cards */}
              <Text style={styles.sectionLabel}>3 Alternative Styles</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stylesScroll}
              >
                {analysis.alternativeStyles.map((style) => {
                  const isSelected = selectedStyle?.name === style.name;
                  return (
                    <Pressable
                      key={style.name}
                      onPress={() => handleSelectStyle(style)}
                      style={[
                        styles.altStyleCard,
                        isSelected && styles.altStyleCardActive,
                      ]}
                    >
                      <View style={styles.altStyleTop}>
                        <Text style={styles.altStyleName}>{style.name}</Text>
                        {isSelected ? (
                          <Ionicons name="checkmark-circle" size={18} color="#F5A623" />
                        ) : null}
                      </View>
                      <Text style={styles.altStyleMood}>{style.mood}</Text>
                      <Text style={styles.altStyleDesc}>{style.description}</Text>
                      <Text style={styles.altStyleTweak}>
                        Camera: {style.camera_tweaks}
                      </Text>
                      <Text style={styles.altStyleTweak}>Pose: {style.pose_tweaks}</Text>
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
                        <Ionicons name="lock-closed-outline" size={17} color="#F8FAFC" />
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
                        <Ionicons name="globe-outline" size={17} color="#0B0C10" />
                        <Text style={styles.publishText}>Publish to Explore</Text>
                      </>
                    )}
                  </Pressable>
                </View>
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
