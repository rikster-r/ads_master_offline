import React from 'react';
import { View, StyleSheet } from 'react-native';
import { GeistText } from '@/components/GeistText';

interface NotesSectionProps {
  note: string;
}

const NotesSection: React.FC<NotesSectionProps> = ({ note }) => {
  if (!note) return null;

  return (
    <View style={styles.section}>
      <GeistText weight={600} style={styles.sectionTitle}>
        Примечание
      </GeistText>
      <View style={styles.noteCard}>
        <GeistText weight={400} style={styles.noteText}>
          {note}
        </GeistText>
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
  noteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 16,
    minHeight: 100,
  },
  noteText: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
  },
});

export default NotesSection;
