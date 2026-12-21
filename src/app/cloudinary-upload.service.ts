import { Injectable } from '@angular/core';
import { CLOUDINARY_CLOUD_NAME } from './cloudinary-url';

/** Unsigned upload preset: no API key or secret is used in the browser. */
const UPLOAD_PRESET = 'salem_products';
const UPLOAD_ENDPOINT = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;

export interface CloudinaryUploadResult {
  secureUrl: string;
  publicId: string;
}

@Injectable({ providedIn: 'root' })
export class CloudinaryUploadService {
  async upload(file: Blob, filename: string): Promise<CloudinaryUploadResult> {
    const form = new FormData();
    form.append('file', file, filename);
    form.append('upload_preset', UPLOAD_PRESET);

    let response: Response;
    try {
      response = await fetch(UPLOAD_ENDPOINT, { method: 'POST', body: form });
    } catch {
      throw new Error('Image upload failed: could not reach Cloudinary.');
    }
    const body = (await response.json().catch(() => null)) as
      | { secure_url?: string; public_id?: string; error?: { message?: string } }
      | null;
    if (!response.ok || !body?.secure_url || !body.public_id) {
      throw new Error(`Image upload failed: ${body?.error?.message ?? `HTTP ${response.status}`}`);
    }
    return { secureUrl: body.secure_url, publicId: body.public_id };
  }
}
