import { Pipe, PipeTransform } from '@angular/core';
import { cloudinaryUrl } from './cloudinary-url';

/** `[src]="product.image | cdnImg: 400"`: optimizes Cloudinary URLs, leaves others alone. */
@Pipe({ name: 'cdnImg', standalone: true })
export class CloudinaryImagePipe implements PipeTransform {
  transform(url: string | null | undefined, width?: number): string {
    return cloudinaryUrl(url, width);
  }
}
