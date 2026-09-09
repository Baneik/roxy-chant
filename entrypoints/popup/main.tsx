import { render } from 'preact';
import { AppBoundary } from '../../src/ui/components/AppBoundary';
import { PopupApp } from '../../src/ui/popup/PopupApp';
import '../../src/ui/styles/base.css';
import '../../src/ui/styles/popup.css';

const root = document.getElementById('app');
if (!root) throw new Error('Popup root element was not found.');
render(
  <AppBoundary>
    <PopupApp />
  </AppBoundary>,
  root,
);
