// Lets the user add their own photo to a food they type in (e.g. a home-cooked dish).
// The photo is cropped square and shrunk to a small JPEG (about 256 px, roughly 20 KB)
// and kept as a data URI on the meal, so it is saved with the meal in Firebase and
// shows on any device without needing a separate file upload.

import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PhotoSource = 'library' | 'camera';

/** The camera option is only offered on phones. */
export const cameraAvailable = Platform.OS !== 'web';

const MAX_SIZE = 256;

/**
 * Opens the gallery or camera. Returns a small JPEG data URI, or null if the user
 * cancelled. Throws an Error with a friendly message if permission was refused.
 */
export async function pickFoodPhoto(source: PhotoSource): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off. Allow it in your phone settings to take a food photo.');
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) throw new Error('Photo access is off. Allow it in your phone settings to choose a food photo.');
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true, // lets the user crop to the food
    aspect: [1, 1],
    quality: 0.8,
  };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;

  const asset = result.assets[0];
  // Shrink the longer side to MAX_SIZE so the saved meal stays small.
  const resize = (asset.width ?? 0) >= (asset.height ?? 0) ? { width: MAX_SIZE } : { height: MAX_SIZE };
  const context = ImageManipulator.manipulate(asset.uri).resize(resize);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ base64: true, compress: 0.6, format: SaveFormat.JPEG });
  if (!saved.base64) throw new Error('Couldn\'t process that photo. Please try another one.');
  return `data:image/jpeg;base64,${saved.base64}`;
}
