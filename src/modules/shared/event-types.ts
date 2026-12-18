export type SupportedEventNames =
  | 'mousedown'
  | 'mouseenter'
  | 'mouseleave'
  | 'mousemove'
  | 'mouseout'
  | 'mouseover'
  | 'mouseup'
  | 'touchcancel'
  | 'touchend'
  | 'touchmove'
  | 'touchstart'
  | 'pointerdown'
  | 'pointermove'
  | 'pointerup'
  | 'pointercancel'
  | 'pointerenter'
  | 'pointerleave'
  | 'pointerover'
  | 'pointerout'
  | 'dragstart'
  | 'dragend'
  | 'dragenter'
  | 'dragexit'
  | 'drag'
  | 'dragover'
  | 'scroll'
  | 'wheel'
  | 'click'
  | 'update'
  | 'contextmenu';

export type SupportedEventFunctionNames =
  | 'onMouseDown'
  | 'onMouseEnter'
  | 'onMouseLeave'
  | 'onMouseMove'
  | 'onMouseOut'
  | 'onMouseOver'
  | 'onMouseUp'
  | 'onTouchCancel'
  | 'onTouchEnd'
  | 'onTouchMove'
  | 'onTouchStart'
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onPointerEnter'
  | 'onPointerLeave'
  | 'onPointerOver'
  | 'onPointerOut'
  | 'onDragStart'
  | 'onDragEnd'
  | 'onDragEnter'
  | 'onDragExit'
  | 'onDrag'
  | 'onDragOver'
  | 'onScroll'
  | 'onWheel'
  | 'onClick'
  | 'onUpdate'
  | 'onContextMenu';

export type SupportedEventTypeMapping = {
  mousedown: 'onMouseDown';
  mouseenter: 'onMouseEnter';
  mouseleave: 'onMouseLeave';
  mousemove: 'onMouseMove';
  mouseout: 'onMouseOut';
  mouseover: 'onMouseOver';
  mouseup: 'onMouseUp';
  touchcancel: 'onTouchCancel';
  touchend: 'onTouchEnd';
  touchmove: 'onTouchMove';
  touchstart: 'onTouchStart';
  pointerdown: 'onPointerDown';
  pointermove: 'onPointerMove';
  pointerup: 'onPointerUp';
  pointercancel: 'onPointerCancel';
  pointerenter: 'onPointerEnter';
  pointerleave: 'onPointerLeave';
  pointerover: 'onPointerOver';
  pointerout: 'onPointerOut';
  dragstart: 'onDragStart';
  dragend: 'onDragEnd';
  dragenter: 'onDragEnter';
  dragexit: 'onDragExit';
  drag: 'onDrag';
  dragover: 'onDragOver';
  scroll: 'onScroll';
  wheel: 'onWheel';
  click: 'onClick';
  update: 'onUpdate';
  contextmenu: 'onContextMenu';
};

export type AtlasEvent<BaseEvent extends Event> = BaseEvent & { atlas: { x: number; y: number }; cancelled?: boolean };

export type SupportedEventFunctions = {
  // Mouse Events
  onMouseDown(e: AtlasEvent<MouseEvent>): void;
  onMouseEnter(e: AtlasEvent<MouseEvent>): void;
  onMouseLeave(e: AtlasEvent<MouseEvent>): void;
  onMouseMove(e: AtlasEvent<MouseEvent>): void;
  onMouseOut(e: AtlasEvent<MouseEvent>): void;
  onMouseOver(e: AtlasEvent<MouseEvent>): void;
  onMouseUp(e: AtlasEvent<MouseEvent>): void;

  // Touch Events
  onTouchCancel(e: AtlasEvent<TouchEvent>): void;
  onTouchEnd(e: AtlasEvent<TouchEvent>): void;
  onTouchMove(e: AtlasEvent<TouchEvent>): void;
  onTouchStart(e: AtlasEvent<TouchEvent>): void;

  // Pointer Events
  onPointerDown(e: AtlasEvent<PointerEvent>): void;
  onPointerMove(e: AtlasEvent<PointerEvent>): void;
  onPointerUp(e: AtlasEvent<PointerEvent>): void;
  onPointerCancel(e: AtlasEvent<PointerEvent>): void;
  onPointerEnter(e: AtlasEvent<PointerEvent>): void;
  onPointerLeave(e: AtlasEvent<PointerEvent>): void;
  onPointerOver(e: AtlasEvent<PointerEvent>): void;
  onPointerOut(e: AtlasEvent<PointerEvent>): void;

  // Drag events
  onDragStart(e: AtlasEvent<DragEvent>): void;
  onDragEnd(e: AtlasEvent<DragEvent>): void;
  onDragEnter(e: AtlasEvent<DragEvent>): void;
  onDragExit(e: AtlasEvent<DragEvent>): void;
  onDrag(e: AtlasEvent<DragEvent>): void;
  onDragOver(e: AtlasEvent<DragEvent>): void;

  // UI Events
  onScroll(e: AtlasEvent<UIEvent>): void;

  // Wheel Events
  onWheel(e: AtlasEvent<WheelEvent>): void;

  // Other
  onClick(e: AtlasEvent<MouseEvent>): void;
  onContextMenu(e: AtlasEvent<MouseEvent>): void;

  // Lifecycle events.
  onUpdate(e: { props: any }): void;
};

export type EventListenerProps = Partial<SupportedEventFunctions>;
