import { render } from 'preact';
import './ui/base.css';
import './app/app.css';
import './app/ocrStatus';
import { App } from './app/App';
import { blockPageZoom } from './app/native';

blockPageZoom();

render(<App />, document.getElementById('app')!);
