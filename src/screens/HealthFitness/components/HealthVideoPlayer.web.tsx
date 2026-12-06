// Web version: a plain iframe (react-native-webview does not run in the browser).
import { View } from 'react-native';
import { radius } from '../hooks/healthTheme';

export function VideoPlayer({ src, title }: { src: string; title: string }) {
  return (
    <View style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' }}>
      <iframe
        src={src}
        title={`Video: ${title}`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        style={{ border: 0, width: '100%', height: '100%' }}
      />
    </View>
  );
}
