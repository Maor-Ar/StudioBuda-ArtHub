import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { useQuery } from '@apollo/client';
import { GET_ALL_USERS, GET_EVENT_RESERVED_REGULARS } from '../services/graphql/queries';

const EDITABLE_FIELDS = [
  'title',
  'description',
  'startTime',
  'duration',
  'instructorName',
  'maxRegistrations',
];

const memberIds = (list = []) => list.map((member) => member.userId).filter(Boolean);

const toFormValues = (values = {}) => ({
  title: String(values.title ?? ''),
  description: String(values.description ?? ''),
  startTime: String(values.startTime ?? '').substring(0, 5),
  duration: String(values.duration ?? ''),
  instructorName: String(values.instructorName ?? ''),
  maxRegistrations: String(values.maxRegistrations ?? ''),
});

export const getEventEditChanges = (initialValues, currentValues) => {
  const initial = toFormValues(initialValues);
  const current = toFormValues(currentValues);
  const changes = {};

  EDITABLE_FIELDS.forEach((field) => {
    if (initial[field] === current[field]) return;
    if (field === 'duration' || field === 'maxRegistrations') {
      const parsed = parseInt(current[field], 10);
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      changes[field] = parsed;
      return;
    }
    changes[field] = current[field];
  });

  if (
    Array.isArray(initialValues?.reservedRegularUserIds) &&
    Array.isArray(currentValues?.reservedRegularUserIds) &&
    initialValues.reservedRegularUserIds.join(',') !== currentValues.reservedRegularUserIds.join(',')
  ) {
    changes.reservedRegularUserIds = currentValues.reservedRegularUserIds;
  }

  return changes;
};

const EventEditModal = ({
  visible,
  eventId = null,
  initialValues,
  onSubmit,
  onClose,
  loading = false,
  title = 'עריכת שיעור',
}) => {
  const [form, setForm] = useState(toFormValues(initialValues));
  const [regulars, setRegulars] = useState([]);
  const [initialRegulars, setInitialRegulars] = useState([]);
  const [regularSearch, setRegularSearch] = useState('');
  const [addRegularOpen, setAddRegularOpen] = useState(false);
  const initialValuesRef = useRef(initialValues);
  initialValuesRef.current = initialValues;

  const { data: regularsData, loading: regularsLoading } = useQuery(GET_EVENT_RESERVED_REGULARS, {
    variables: { eventId },
    skip: !visible || !eventId,
    fetchPolicy: 'network-only',
  });
  const { data: usersData } = useQuery(GET_ALL_USERS, {
    skip: !visible || !eventId || !addRegularOpen,
    fetchPolicy: 'cache-first',
  });

  useEffect(() => {
    if (visible) {
      setForm(toFormValues(initialValuesRef.current));
      setRegularSearch('');
      setAddRegularOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || !eventId || regularsLoading) return;
    const list = (regularsData?.eventReservedRegulars || []).map((member) => ({
      userId: member.userId,
      displayName: member.displayName,
    }));
    setRegulars(list);
    setInitialRegulars(list);
  }, [visible, eventId, regularsData, regularsLoading]);

  const regularUserMatches = useMemo(() => {
    const query = regularSearch.trim().toLowerCase();
    const existing = new Set(regulars.map((member) => member.userId));
    return (usersData?.users || [])
      .filter((user) => !existing.has(user.id))
      .filter((user) => {
        if (!query) return true;
        const name = `${user.firstName || ''} ${user.lastName || ''} ${user.email || ''}`.toLowerCase();
        return name.includes(query);
      })
      .slice(0, 8);
  }, [regularSearch, regulars, usersData]);

  const regularsReady = Boolean(eventId) && !regularsLoading;
  const changes = getEventEditChanges(
    {
      ...initialValues,
      reservedRegularUserIds: regularsReady ? memberIds(initialRegulars) : undefined,
    },
    {
      ...form,
      reservedRegularUserIds: regularsReady ? memberIds(regulars) : undefined,
    }
  );
  const canSave = Object.keys(changes).length > 0 && !loading && (!eventId || regularsReady);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView showsVerticalScrollIndicator={false}>
            <Text style={styles.label}>שם השיעור</Text>
            <TextInput
              style={styles.input}
              value={form.title}
              onChangeText={(value) => setForm((prev) => ({ ...prev, title: value }))}
              placeholderTextColor="#B0A0B8"
            />

            <Text style={styles.label}>תיאור</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={form.description}
              onChangeText={(value) => setForm((prev) => ({ ...prev, description: value }))}
              placeholderTextColor="#B0A0B8"
              multiline
            />

            <Text style={styles.label}>שעת התחלה (HH:mm)</Text>
            <TextInput
              style={styles.input}
              value={form.startTime}
              onChangeText={(value) => setForm((prev) => ({ ...prev, startTime: value }))}
              placeholder="18:00"
              placeholderTextColor="#B0A0B8"
            />

            <Text style={styles.label}>משך (דקות)</Text>
            <TextInput
              style={styles.input}
              value={form.duration}
              onChangeText={(value) => setForm((prev) => ({ ...prev, duration: value }))}
              keyboardType="numeric"
              placeholderTextColor="#B0A0B8"
            />

            <Text style={styles.label}>מדריך/ה</Text>
            <TextInput
              style={styles.input}
              value={form.instructorName}
              onChangeText={(value) => setForm((prev) => ({ ...prev, instructorName: value }))}
              placeholderTextColor="#B0A0B8"
            />

            <Text style={styles.label}>מקס׳ משתתפים</Text>
            <TextInput
              style={styles.input}
              value={form.maxRegistrations}
              onChangeText={(value) => setForm((prev) => ({ ...prev, maxRegistrations: value }))}
              keyboardType="numeric"
              placeholderTextColor="#B0A0B8"
            />

            {eventId ? (
              <View style={styles.regularsBlock}>
                <Text style={styles.label}>קבועים</Text>
                <Text style={styles.regularsHelp}>
                  הרשימה נשמרת לפי היקף העריכה שנבחר. הוספה של מי שכבר שמור בשיעור אחר מעבירה את המקום לכאן.
                </Text>
                {regularsLoading ? (
                  <Text style={styles.regularsHelp}>טוען קבועים...</Text>
                ) : regulars.length === 0 ? (
                  <Text style={styles.emptyRegularsText}>אין קבועים בשיעור זה</Text>
                ) : (
                  regulars.map((member) => (
                    <View key={member.userId} style={styles.personRow}>
                      <TouchableOpacity
                        onPress={() =>
                          setRegulars((prev) => prev.filter((item) => item.userId !== member.userId))
                        }
                        accessibilityRole="button"
                        accessibilityLabel="הסר קבוע"
                      >
                        <Text style={styles.personRemoveText}>הסר קבוע</Text>
                      </TouchableOpacity>
                      <Text style={styles.personName} numberOfLines={1}>
                        {member.displayName}
                      </Text>
                    </View>
                  ))
                )}
                <TouchableOpacity
                  style={styles.addRegularButton}
                  onPress={() => setAddRegularOpen((open) => !open)}
                >
                  <Text style={styles.addRegularButtonText}>
                    {addRegularOpen ? 'סגור חיפוש' : '+ הוסף קבוע'}
                  </Text>
                </TouchableOpacity>
                {addRegularOpen ? (
                  <>
                    <TextInput
                      style={styles.regularSearchInput}
                      value={regularSearch}
                      onChangeText={setRegularSearch}
                      placeholder="חיפוש לפי שם או אימייל"
                      placeholderTextColor="#B0A0B8"
                    />
                    {regularUserMatches.map((user) => (
                      <TouchableOpacity
                        key={user.id}
                        style={styles.userPickRow}
                        onPress={() => {
                          const displayName =
                            `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email || 'משתמש';
                          setRegulars((prev) =>
                            prev.some((item) => item.userId === user.id)
                              ? prev
                              : [...prev, { userId: user.id, displayName }]
                          );
                          setRegularSearch('');
                        }}
                      >
                        <Text style={styles.personName}>
                          {user.firstName} {user.lastName}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={onClose}
              disabled={loading}
            >
              <Text style={styles.secondaryButtonText}>ביטול</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryButton, !canSave && styles.disabledButton]}
              onPress={() => onSubmit(changes)}
              disabled={!canSave}
            >
              <Text style={styles.primaryButtonText}>{loading ? 'שומר...' : 'שמור'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  card: {
    backgroundColor: '#4E0D66',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 209, 227, 0.35)',
    padding: 16,
    maxHeight: '85%',
  },
  title: {
    color: '#FFD1E3',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginBottom: 12,
  },
  label: {
    color: '#FFE2ED',
    fontSize: 14,
    marginTop: 10,
    marginBottom: 6,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  input: {
    backgroundColor: 'rgba(255, 209, 227, 0.15)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 209, 227, 0.3)',
    color: '#FFFFFF',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  textArea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 10,
  },
  primaryButton: {
    flex: 1,
    backgroundColor: '#AB5FBD',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: 'rgba(255, 209, 227, 0.16)',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#FFD1E3',
    fontSize: 15,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
  regularsBlock: {
    marginTop: 6,
  },
  regularsHelp: {
    color: '#FFD1E3',
    textAlign: 'right',
    writingDirection: 'rtl',
    marginBottom: 8,
    fontSize: 12,
    lineHeight: 18,
    opacity: 0.9,
  },
  emptyRegularsText: {
    color: '#D4B8E0',
    fontSize: 13,
    textAlign: 'right',
    writingDirection: 'rtl',
    marginBottom: 6,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 209, 227, 0.12)',
  },
  personName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'right',
    writingDirection: 'rtl',
    flex: 1,
    marginLeft: 10,
  },
  personRemoveText: {
    color: '#FFD1E3',
    fontSize: 13,
    fontWeight: '600',
    opacity: 0.8,
  },
  addRegularButton: {
    alignSelf: 'stretch',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 209, 227, 0.45)',
    borderStyle: 'dashed',
    minHeight: 44,
    paddingVertical: 10,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRegularButtonText: {
    color: '#FFD1E3',
    fontWeight: '700',
    fontSize: 14,
  },
  regularSearchInput: {
    marginTop: 8,
    backgroundColor: 'rgba(255, 209, 227, 0.15)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: '#FFFFFF',
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  userPickRow: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'flex-end',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 209, 227, 0.12)',
  },
});

export default EventEditModal;
