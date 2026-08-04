import { registerRootComponent } from 'expo';

import React from 'react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './useTheme';

const Root = () =>
  React.createElement(ErrorBoundary, null,
    React.createElement(ThemeProvider, null, React.createElement(App)));

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
