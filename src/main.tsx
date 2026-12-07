import { render } from 'preact';
import './ui/base.css';
import './app/app.css';
import './app/ocrStatus';
import { App } from './app/App';

render(<App />, document.getElementById('app')!);
