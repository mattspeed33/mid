"use client";

// Leaflet map for the guest portal. Two modes:
//  - "browse": one price-pill marker per property; fits all pins; click opens the
//    listing and hovering a card highlights the matching pin (and vice-versa).
//  - "detail": a single translucent circle over the approximate area (no exact pin).
//
// Rendered only on the client — portal-booking imports it via next/dynamic with
// ssr:false, since Leaflet touches `window`. Markers use L.divIcon (styled by
// .gp-pin in portal.css), so we don't depend on Leaflet's default icon assets.

import { useEffect } from "react";
import { MapContainer, TileLayer, Marker, Circle, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string; // price pill text, e.g. "$2,400"
}

function pinIcon(label: string, active: boolean): L.DivIcon {
  const safe = label.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
  return L.divIcon({
    className: "gp-pin-anchor",
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<div class="gp-pin${active ? " is-active" : ""}">${safe}</div>`,
  });
}

// Fit the view to the markers (or center a single one) whenever the set changes.
function FitToPoints({ points }: { points: MapPoint[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], 12);
    } else {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    }
    // Container size can change (mobile list/map toggle, sidebar layout) — make
    // sure tiles fill correctly once we're laid out.
    const t = setTimeout(() => map.invalidateSize(), 0);
    return () => clearTimeout(t);
  }, [map, points]);
  return null;
}

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIB =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function PortalMap({
  mode,
  points,
  activeId,
  onOpen,
  onHover,
}: {
  mode: "browse" | "detail";
  points: MapPoint[];
  activeId?: string | null;
  onOpen?: (id: string) => void;
  onHover?: (id: string | null) => void;
}) {
  const center: [number, number] = points.length
    ? [points[0].lat, points[0].lng]
    : [39.5, -98.35]; // continental-US fallback (no points yet)

  return (
    <MapContainer
      center={center}
      zoom={11}
      scrollWheelZoom={false}
      zoomControl={mode === "browse"}
      dragging={mode === "browse"}
      doubleClickZoom={mode === "browse"}
      attributionControl
    >
      <TileLayer url={OSM_URL} attribution={OSM_ATTRIB} />
      <FitToPoints points={points} />

      {mode === "detail" && points.length > 0 && (
        <Circle
          center={[points[0].lat, points[0].lng]}
          radius={1100}
          pathOptions={{
            // Leaflet writes vector colors as SVG attributes, so a CSS var won't
            // resolve here — use the median-orange hex directly.
            color: "#FF6A3D",
            fillColor: "#FF6A3D",
            fillOpacity: 0.12,
            weight: 1.5,
          }}
        />
      )}

      {mode === "browse" &&
        points.map((p) => (
          <Marker
            key={p.id}
            position={[p.lat, p.lng]}
            icon={pinIcon(p.label, p.id === activeId)}
            zIndexOffset={p.id === activeId ? 1000 : 0}
            eventHandlers={{
              click: () => onOpen?.(p.id),
              mouseover: () => onHover?.(p.id),
              mouseout: () => onHover?.(null),
            }}
          />
        ))}
    </MapContainer>
  );
}
