import { ImageService } from '@iiif/presentation-3';
import { getId, GetTile } from './shared';
import { getImageServiceLoader } from './image-service-loader';

export async function getTileFromImageService(infoJsonId: string, width: number, height: number): Promise<GetTile> {
  const imageService = await getImageServiceLoader().loadService({
    id: infoJsonId,
    width: width,
    height: height,
  });

  return {
    id: getId(imageService),
    width: width,
    height: height,
    imageService: imageService as ImageService,
    thumbnail: undefined,
  };
}
