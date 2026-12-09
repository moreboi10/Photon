import type { PictureCard } from '@/types/pictureCard';

let activeReferenceCard: PictureCard | null = null;

export function setActiveReferenceCard(card: PictureCard | null): void {
  activeReferenceCard = card;
}

export function getActiveReferenceCard(): PictureCard | null {
  return activeReferenceCard;
}
