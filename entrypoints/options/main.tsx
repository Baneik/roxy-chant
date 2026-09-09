import { render } from 'preact';
import { OptionsApp } from '../../src/ui/options/OptionsApp';
import '../../src/ui/styles/base.css';
import '../../src/ui/styles/options.css';

const root = document.getElementById('app');
if (!root) throw new Error('Options root element was not found.');
render(<OptionsApp />, root);
