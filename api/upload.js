// Lets the browser upload media straight to Vercel Blob so Instagram can fetch it by public URL.
// Needs a Blob store connected to the project (Vercel → Storage → Blob), which sets BLOB_READ_WRITE_TOKEN.
import { handleUpload } from '@vercel/blob/client';
import { fetchT, limited } from '../lib/http.js';

// Only someone with a connected account may upload, or strangers could fill the storage.
const WHO = {
  instagram: 'https://graph.instagram.com/v23.0/me?fields=user_id', facebook: 'https://graph.facebook.com/v23.0/me?fields=id',
  google: 'https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', linkedin: 'https://api.linkedin.com/v2/userinfo',
  tiktok: 'https://open.tiktokapis.com/v2/user/info/?fields=open_id',
};
async function known(payload) {
  let p; try { p = JSON.parse(payload || '{}'); } catch { return false; }
  if (!p.token || !Object.hasOwn(WHO, p.p)) return false;
  return (await fetchT(WHO[p.p], { headers: { Authorization: `Bearer ${p.token}` } })).ok;
}

export default async function handler(req, res) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(501).json({ error: 'Media upload not set up: connect a Vercel Blob store.' });
  if (limited(req, res, 'upload', 30)) return;
  try {
    const json = await handleUpload({
      body: req.body, request: req,
      onBeforeGenerateToken: async (_path, clientPayload) => {
        if (!(await known(clientPayload))) throw new Error('Connect an account before uploading.');
        return {
        allowedContentTypes: ['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'],
        maximumSizeInBytes: 300 * 1024 * 1024, addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {},
    });
    res.json(json);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}
