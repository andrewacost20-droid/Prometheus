import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';

/**
 * Catches render crashes so a bug shows a recoverable screen instead of a
 * blank white app. Without this, one bad render kills the whole session —
 * and the user has no idea their logged sets are still safe in the database.
 */

interface State { error: Error | null }

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <View style={s.root}>
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.title}>Something broke</Text>
          <Text style={s.body}>
            The app hit an error and stopped. Your workout history is safe — it's stored on this
            device and nothing was lost.
          </Text>
          <TouchableOpacity style={s.btn} onPress={() => this.setState({ error: null })}>
            <Text style={s.btnText}>Try again</Text>
          </TouchableOpacity>
          <Text style={s.detailLabel}>Details (helpful for a bug report)</Text>
          <Text style={s.detail}>{String(error?.message ?? error)}</Text>
        </ScrollView>
      </View>
    );
  }
}

const s = StyleSheet.create({
  root:    { flex: 1, backgroundColor: '#15181A' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 28 },
  title:   { color: '#EDF1F3', fontSize: 24, fontWeight: '800', marginBottom: 12 },
  body:    { color: '#A5AFB6', fontSize: 15, lineHeight: 22, marginBottom: 26 },
  btn:     { backgroundColor: '#FF7043', borderRadius: 12, paddingVertical: 15, alignItems: 'center' },
  btnText: { color: '#15181A', fontSize: 16, fontWeight: '800' },
  detailLabel: { color: '#78818A', fontSize: 11, letterSpacing: 1.4, marginTop: 32, marginBottom: 6 },
  detail:  { color: '#78818A', fontSize: 12, lineHeight: 18 },
});
