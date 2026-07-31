import React, { useRef } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { GeistText } from '@/components/GeistText';

interface WorkDoneSectionProps {
  workDone: string;
  onWorkDoneChange: (text: string) => void;
  editable?: boolean;
}

const WorkDoneSection: React.FC<WorkDoneSectionProps> = ({
  workDone,
  onWorkDoneChange,
  editable = true,
}) => {
  const textInputRef = useRef<TextInput>(null);

  return (
    <View style={styles.section}>
      <GeistText weight={600} style={styles.sectionTitle}>
        Произведенная работа
      </GeistText>
      <View style={styles.card}>
        {editable ? (
          <TextInput
            ref={textInputRef}
            style={styles.input}
            placeholder="Опишите выполненную работу..."
            value={workDone}
            onChangeText={onWorkDoneChange}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
          />
        ) : (
          <GeistText weight={400} style={styles.text}>
            {workDone || '—'}
          </GeistText>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 24,
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 18,
    color: '#09090B',
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 16,
    minHeight: 100,
  },
  input: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
    textAlignVertical: 'top',
    fontFamily: 'Geist-Regular',
    paddingVertical: 4,
  },
  text: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
  },
});

export default WorkDoneSection;
