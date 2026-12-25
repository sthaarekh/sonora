export type Tags = {
  title: string;
  artist: string;
  album: string;
  date: string;
  genre: string;
  track: string;
};
export type Track = Tags & {
  id: string;
  format: string;
  duration: number;
  height: number;
  audio: boolean;
  cover: boolean;
  size: number;
  hash: string;
  favorite?: boolean;
  played?: number;
  added: number;
  listen?: boolean;
  temporary?: boolean;
  progressive?: boolean;
  streamId?: string;
  validUntil?: number;
  youtube?: string;
};
export type Job = Track & {
  state: string;
  progress: number;
  rate: number;
  download?: string;
  original?: string;
  sourceExt?: string;
  error?: string;
};
export type Library = {
  tracks: Track[];
  lists: { name: string; ids: string[] }[];
  version: number;
};
export const blank: Library = { tracks: [], lists: [], version: 0 };
export const heights = [360, 480, 720, 1080, 1440, 2160];
export const formats = ["mp3", "m4a", "aac", "flac", "mp4", "webm"];
export const clock = (n: number) =>
  Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
