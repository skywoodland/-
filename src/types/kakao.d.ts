/* 카카오맵 JS SDK에서 쓰는 부분만 최소로 선언 */
declare namespace kakao.maps {
  function load(cb: () => void): void;
  class LatLng {
    constructor(lat: number, lng: number);
  }
  class LatLngBounds {
    constructor();
    extend(latlng: LatLng): void;
  }
  class Map {
    constructor(container: HTMLElement, options: { center: LatLng; level?: number; draggable?: boolean; scrollwheel?: boolean; disableDoubleClickZoom?: boolean });
    setBounds(bounds: LatLngBounds, paddingTop?: number, paddingRight?: number, paddingBottom?: number, paddingLeft?: number): void;
    setCenter(latlng: LatLng): void;
    setLevel(level: number): void;
    setZoomable(zoomable: boolean): void;
    setDraggable(draggable: boolean): void;
    relayout(): void;
    panTo(latlng: LatLng): void;
    addControl(control: ZoomControl, position: number): void;
    getProjection(): { containerPointFromCoords(latlng: LatLng): { x: number; y: number } };
  }
  namespace event {
    function addListener(target: unknown, type: string, handler: () => void): void;
    function removeListener(target: unknown, type: string, handler: () => void): void;
  }
  class ZoomControl {
    constructor();
  }
  const ControlPosition: { RIGHT: number; TOPRIGHT: number; BOTTOMRIGHT: number };
  class CustomOverlay {
    constructor(options: { position: LatLng; content: HTMLElement | string; yAnchor?: number; xAnchor?: number; zIndex?: number; clickable?: boolean; map?: Map });
    setMap(map: Map | null): void;
  }
  class Polyline {
    constructor(options: { path: LatLng[]; strokeWeight?: number; strokeColor?: string; strokeOpacity?: number; strokeStyle?: string; map?: Map });
    setMap(map: Map | null): void;
  }
}

interface Window {
  kakao?: typeof kakao;
}
