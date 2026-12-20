import React from 'react';
import { BedDouble, Bus, Camera, Compass, ImageOff, Plane, Ticket, TrainFront, Utensils } from 'lucide-react';
import './ServicePhotoPlaceholder.css';

const icons = [
  [/flight/, Plane],
  [/train|rail|refused_ticket/, TrainFront],
  [/transfer|transport|driver|car|ride/, Bus],
  [/hotel|room|hall/, BedDouble],
  [/tour|guide|activity|excursion/, Compass],
  [/ticket|event/, Ticket],
  [/food|restaurant|meal|dinner/, Utensils],
  [/photo|media|video/, Camera],
];

export default function ServicePhotoPlaceholder({ category, label }) {
  const Icon = icons.find(([pattern]) => pattern.test(category))?.[1] || ImageOff;
  return <div className="service-photo-placeholder">
    <span className="service-photo-placeholder-icon"><Icon aria-hidden="true" strokeWidth={1.55}/></span>
    <span className="service-photo-placeholder-label">{label}</span>
  </div>;
}
