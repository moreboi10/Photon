import { Ionicons } from '@expo/vector-icons';
import * as Contacts from 'expo-contacts';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { API_BASE_URL, matchContacts, sendCardById } from '@/services/api';
import type { MatchedContact, PictureCard } from '@/types/pictureCard';

interface UnmatchedContact {
  id: string;
  name: string;
  subtitle: string;
}

interface SendToContactModalProps {
  visible: boolean;
  card: PictureCard | null;
  onClose: () => void;
}

export function SendToContactModal({
  visible,
  card,
  onClose,
}: SendToContactModalProps) {
  const [loading, setLoading] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [friends, setFriends] = useState<MatchedContact[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedContact[]>([]);
  const [message, setMessage] = useState('');
  const [webLookupQuery, setWebLookupQuery] = useState('');
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sendingToId, setSendingToId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!visible || !card) return;
    let mounted = true;

    async function loadContactsAndMatch() {
      if (Platform.OS === 'web') {
        setFriends([]);
        setUnmatched([]);
        setErrorMsg(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setPermissionDenied(false);
      setErrorMsg(null);

      try {

        const { status } = await Contacts.requestPermissionsAsync();
        if (status !== 'granted') {
          if (mounted) setPermissionDenied(true);
          return;
        }

        const { data } = await Contacts.getContactsAsync({
          fields: [Contacts.Fields.Emails, Contacts.Fields.PhoneNumbers],
        });

        const emailsSet = new Set<string>();
        const phonesSet = new Set<string>();
        const contactSummaries: { name: string; emails: string[]; phones: string[] }[] = [];

        for (const c of data) {
          const cEmails = (c.emails ?? [])
            .map((e) => e.email?.trim().toLowerCase())
            .filter((e): e is string => Boolean(e));
          const cPhones = (c.phoneNumbers ?? [])
            .map((p) => p.number?.trim())
            .filter((p): p is string => Boolean(p));

          cEmails.forEach((e) => emailsSet.add(e));
          cPhones.forEach((p) => phonesSet.add(p));

          if (cEmails.length > 0 || cPhones.length > 0) {
            contactSummaries.push({
              name: c.name || cEmails[0] || cPhones[0] || 'Contact',
              emails: cEmails,
              phones: cPhones,
            });
          }
        }

        const matched = await matchContacts(
          Array.from(emailsSet),
          Array.from(phonesSet),
        );

        const matchedEmails = new Set(
          matched.map((m) => m.email?.toLowerCase()).filter(Boolean),
        );
        const matchedPhonesLast10 = new Set(
          matched
            .map((m) => m.phone?.replace(/\D/g, '').slice(-10))
            .filter((p): p is string => Boolean(p && p.length >= 10)),
        );

        const nonRegistered: UnmatchedContact[] = [];
        for (let i = 0; i < contactSummaries.length; i++) {
          const item = contactSummaries[i];
          const isMatched =
            item.emails.some((e) => matchedEmails.has(e)) ||
            item.phones.some((p) =>
              matchedPhonesLast10.has(p.replace(/\D/g, '').slice(-10)),
            );
          if (!isMatched && nonRegistered.length < 25) {
            nonRegistered.push({
              id: `${i}-${item.name}`,
              name: item.name,
              subtitle: item.phones[0] || item.emails[0] || '',
            });
          }
        }

        if (mounted) {
          setFriends(matched);
          setUnmatched(nonRegistered);
        }
      } catch (err) {
        if (mounted) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load contacts.',
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadContactsAndMatch();
    return () => {
      mounted = false;
    };
  }, [visible, card]);

  async function handleSendCard(recipient: MatchedContact) {
    if (!card || sendingToId) return;
    setSendingToId(recipient.id);
    try {
      await sendCardById(card.id, recipient.id, message.trim() || undefined);
      setSentIds((prev) => ({ ...prev, [recipient.id]: true }));
      Alert.alert(
        'Card Sent',
        `Sent "${card.title}" to ${recipient.full_name || recipient.email || 'your friend'}.`,
      );
    } catch (err) {
      Alert.alert(
        'Send failed',
        err instanceof Error ? err.message : 'Could not send Picture Card.',
      );
    } finally {
      setSendingToId(null);
    }
  }

  async function handleWebLookup() {
    const raw = webLookupQuery.trim();
    if (!raw || searchingWeb) return;

    setSearchingWeb(true);
    setErrorMsg(null);
    try {
      const isEmail = raw.includes('@');
      const matched = await matchContacts(
        isEmail ? [raw.toLowerCase()] : [],
        isEmail ? [] : [raw],
      );
      setFriends(matched);
      if (matched.length === 0) {
        setErrorMsg('No PHOTON user found for that email or phone number.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Contact lookup failed.');
    } finally {
      setSearchingWeb(false);
    }
  }

  async function handleCopyShareLink() {
    if (!card) return;
    const shareUrl = `${API_BASE_URL}/cards/${card.id}`;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
      return;
    }
    await handleInviteShare();
  }

  async function handleInviteShare(contactName?: string) {
    if (!card) return;
    try {
      await Share.share({
        title: card.title,
        message: `${contactName ? `Hey ${contactName}, try` : 'Try'} recreating "${card.title}" with me on PHOTON: ${API_BASE_URL}/cards/${card.id}`,
      });
    } catch {
      // cancelled
    }
  }

  if (!card) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Send Picture Card</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {card.title}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color="#F8FAFC" />
            </Pressable>
          </View>

          <TextInput
            style={styles.messageInput}
            value={message}
            onChangeText={setMessage}
            placeholder="Add an optional note for your friend..."
            placeholderTextColor="#64748B"
          />

          {Platform.OS === 'web' ? (
            <View style={styles.webSearchBlock}>
              <View style={styles.webSearchRow}>
                <TextInput
                  style={styles.webSearchInput}
                  value={webLookupQuery}
                  onChangeText={setWebLookupQuery}
                  placeholder="Friend's email or phone number..."
                  placeholderTextColor="#64748B"
                  autoCapitalize="none"
                  onSubmitEditing={handleWebLookup}
                />
                <Pressable
                  style={styles.webSearchBtn}
                  onPress={handleWebLookup}
                  disabled={searchingWeb}
                >
                  {searchingWeb ? (
                    <ActivityIndicator size="small" color="#0B0C10" />
                  ) : (
                    <Text style={styles.webSearchBtnText}>Find</Text>
                  )}
                </Pressable>
              </View>

              <Pressable
                style={styles.copyLinkBtn}
                onPress={handleCopyShareLink}
              >
                <Ionicons
                  name={copiedLink ? 'checkmark-circle' : 'copy-outline'}
                  size={16}
                  color={copiedLink ? '#22C55E' : '#38BDF8'}
                />
                <Text
                  style={[
                    styles.copyLinkText,
                    copiedLink && styles.copyLinkTextCopied,
                  ]}
                >
                  {copiedLink ? 'Share Link Copied!' : 'Copy Share Link'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#F5A623" size="large" />
              <Text style={styles.hintText}>Matching contacts on PHOTON...</Text>
            </View>
          ) : permissionDenied ? (
            <View style={styles.centerBox}>
              <Ionicons name="people-outline" size={34} color="#F5A623" />
              <Text style={styles.hintText}>
                Contacts permission was denied. You can still share via the system Share Sheet.
              </Text>
              <Pressable
                style={styles.shareFallbackBtn}
                onPress={() => handleInviteShare()}
              >
                <Ionicons name="share-outline" size={18} color="#0B0C10" />
                <Text style={styles.shareFallbackText}>Share via Share Sheet</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
              {errorMsg ? (
                <Text style={styles.errorText}>{errorMsg}</Text>
              ) : null}

              <Text style={styles.sectionTitle}>Friends on PHOTON</Text>
              {friends.length === 0 ? (
                <Text style={styles.emptySectionText}>
                  None of your contacts are on PHOTON yet. Invite them below!
                </Text>
              ) : (
                friends.map((friend) => {
                  const isSent = Boolean(sentIds[friend.id]);
                  const isSending = sendingToId === friend.id;
                  return (
                    <View key={friend.id} style={styles.contactRow}>
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                          {(friend.full_name || friend.email || 'P')
                            .charAt(0)
                            .toUpperCase()}
                        </Text>
                      </View>
                      <View style={styles.contactInfo}>
                        <Text style={styles.contactName} numberOfLines={1}>
                          {friend.full_name || friend.email || 'PHOTON User'}
                        </Text>
                        <Text style={styles.contactSub} numberOfLines={1}>
                          {friend.email || friend.phone}
                        </Text>
                      </View>
                      <Pressable
                        style={[
                          styles.sendBtn,
                          isSent && styles.sentBtn,
                        ]}
                        disabled={isSending || isSent}
                        onPress={() => handleSendCard(friend)}
                      >
                        {isSending ? (
                          <ActivityIndicator size="small" color="#0B0C10" />
                        ) : (
                          <Text
                            style={[
                              styles.sendBtnText,
                              isSent && styles.sentBtnText,
                            ]}
                          >
                            {isSent ? 'Sent' : 'Send Card'}
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  );
                })
              )}

              <Text style={[styles.sectionTitle, styles.inviteHeader]}>
                Invite to PHOTON
              </Text>
              {unmatched.length === 0 ? (
                <Pressable
                  style={styles.shareFallbackBtn}
                  onPress={() => handleInviteShare()}
                >
                  <Ionicons name="share-outline" size={18} color="#0B0C10" />
                  <Text style={styles.shareFallbackText}>Invite via Share Sheet</Text>
                </Pressable>
              ) : (
                unmatched.map((contact) => (
                  <View key={contact.id} style={styles.contactRow}>
                    <View style={styles.avatarMuted}>
                      <Text style={styles.avatarMutedText}>
                        {contact.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.contactInfo}>
                      <Text style={styles.contactName} numberOfLines={1}>
                        {contact.name}
                      </Text>
                      {contact.subtitle ? (
                        <Text style={styles.contactSub} numberOfLines={1}>
                          {contact.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      style={styles.inviteBtn}
                      onPress={() => handleInviteShare(contact.name)}
                    >
                      <Text style={styles.inviteBtnText}>Invite</Text>
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#14161D',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#232634',
    maxHeight: '82%',
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '600',
  },
  messageInput: {
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 12,
  },
  hintText: {
    color: '#94A3B8',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  errorText: {
    color: '#F87171',
    fontSize: 13,
    marginBottom: 8,
  },
  listScroll: {
    maxHeight: 420,
  },
  listContent: {
    paddingBottom: 24,
    gap: 10,
  },
  sectionTitle: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  inviteHeader: {
    marginTop: 8,
    color: '#94A3B8',
  },
  emptySectionText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F5A623',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#0B0C10',
    fontWeight: '800',
    fontSize: 15,
  },
  avatarMuted: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#1C202B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarMutedText: {
    color: '#94A3B8',
    fontWeight: '700',
    fontSize: 15,
  },
  contactInfo: {
    flex: 1,
    gap: 2,
  },
  contactName: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  contactSub: {
    color: '#94A3B8',
    fontSize: 12,
  },
  sendBtn: {
    backgroundColor: '#F5A623',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  sentBtn: {
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#22C55E',
  },
  sendBtnText: {
    color: '#0B0C10',
    fontSize: 12,
    fontWeight: '800',
  },
  sentBtnText: {
    color: '#22C55E',
  },
  inviteBtn: {
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#2E3446',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  inviteBtnText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  shareFallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F5A623',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  shareFallbackText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '800',
  },
  webSearchBlock: {
    gap: 8,
  },
  webSearchRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  webSearchInput: {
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
  webSearchBtn: {
    backgroundColor: '#F5A623',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  webSearchBtnText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '800',
  },
  copyLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    paddingVertical: 10,
    borderRadius: 12,
  },
  copyLinkText: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '700',
  },
  copyLinkTextCopied: {
    color: '#22C55E',
  },
});
