// Phone version: plays a YouTube video inside the app with react-native-webview.
// The web build uses VideoPlayer.web.tsx (a plain iframe) instead.
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { radius } from '../hooks/healthTheme';

/**
 * YouTube refuses to play embeds that arrive with no page address (error 153),
 * so the iframe is loaded inside a small HTML page with a base URL.
 */
function page(src: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
<body><iframe src="${src}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen
referrerpolicy="strict-origin-when-cross-origin" title="Workout video"></iframe></body></html>`;
}

export function VideoPlayer({ src, title }: { src: string; title: string }) {
  return (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' }} accessibilityLabel={`Video: ${title}`}>
      <WebView
        source={{ html: page(src), baseUrl: 'https://healthfitness.app' }}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        style={{ backgroundColor: '#000' }}
      />
    </View>
  );
}
