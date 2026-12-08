'use client';

import React, { forwardRef, type HTMLAttributes, type ButtonHTMLAttributes } from 'react';

type MotionDivProps = HTMLAttributes<HTMLDivElement> & {
  initial?: any;
  animate?: any;
  exit?: any;
  transition?: any;
};

type MotionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  initial?: any;
  animate?: any;
  exit?: any;
  transition?: any;
};

type MotionLiProps = React.LiHTMLAttributes<HTMLLIElement> & {
  initial?: any;
  animate?: any;
  exit?: any;
  transition?: any;
};

type MotionSpanProps = HTMLAttributes<HTMLSpanElement> & {
  initial?: any;
  animate?: any;
  exit?: any;
  transition?: any;
};

const Div = forwardRef<HTMLDivElement, MotionDivProps>(function MotionDiv(
  { initial: _i, animate: _a, exit: _e, transition: _t, className = '', ...rest },
  ref
) {
  return <div ref={ref} className={`animate-rise ${className}`} {...rest} />;
});

const Button = forwardRef<HTMLButtonElement, MotionButtonProps>(function MotionButton(
  { initial: _i, animate: _a, exit: _e, transition: _t, className = '', ...rest },
  ref
) {
  return <button ref={ref} className={className} {...rest} />;
});

const Li = forwardRef<HTMLLIElement, MotionLiProps>(function MotionLi(
  { initial: _i, animate: _a, exit: _e, transition: _t, className = '', ...rest },
  ref
) {
  return <li ref={ref} className={`animate-rise ${className}`} {...rest} />;
});

const Span = forwardRef<HTMLSpanElement, MotionSpanProps>(function MotionSpan(
  { initial: _i, animate: _a, exit: _e, transition: _t, className = '', ...rest },
  ref
) {
  return <span ref={ref} className={className} {...rest} />;
});

const H1 = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement> & { initial?: any; animate?: any; transition?: any }>(
  function MotionH1({ initial: _i, animate: _a, transition: _t, className = '', ...rest }, ref) {
    return <h1 ref={ref} className={`animate-rise ${className}`} {...rest} />;
  }
);

const P = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLParagraphElement> & { initial?: any; animate?: any; transition?: any }>(
  function MotionP({ initial: _i, animate: _a, transition: _t, className = '', ...rest }, ref) {
    return <p ref={ref} className={`animate-rise ${className}`} {...rest} />;
  }
);

export const motion = {
  div: Div,
  button: Button,
  li: Li,
  span: Span,
  h1: H1,
  p: P,
};

export function AnimatePresence({ children }: { children: React.ReactNode; mode?: string }) {
  return <>{children}</>;
}
