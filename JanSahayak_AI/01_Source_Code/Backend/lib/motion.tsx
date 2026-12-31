'use client';

import React, { type ReactNode } from 'react';

type MotionProps = Record<string, any>;

function stripMotionProps(props: MotionProps) {
  const {
    initial: _i,
    animate: _a,
    exit: _e,
    transition: _t,
    variants: _v,
    whileHover: _wh,
    whileTap: _wt,
    layout: _l,
    layoutId: _lid,
    ...rest
  } = props;
  return rest;
}

export const motion = {
  div: React.forwardRef<HTMLDivElement, MotionProps>(function MotionDiv(props, ref) {
    return <div ref={ref} {...stripMotionProps(props)} />;
  }),
  span: React.forwardRef<HTMLSpanElement, MotionProps>(function MotionSpan(props, ref) {
    return <span ref={ref} {...stripMotionProps(props)} />;
  }),
  h1: React.forwardRef<HTMLHeadingElement, MotionProps>(function MotionH1(props, ref) {
    return <h1 ref={ref} {...stripMotionProps(props)} />;
  }),
  p: React.forwardRef<HTMLParagraphElement, MotionProps>(function MotionP(props, ref) {
    return <p ref={ref} {...stripMotionProps(props)} />;
  }),
  aside: React.forwardRef<HTMLElement, MotionProps>(function MotionAside(props, ref) {
    return <aside ref={ref} {...stripMotionProps(props)} />;
  }),
  button: React.forwardRef<HTMLButtonElement, MotionProps>(function MotionButton(props, ref) {
    return <button ref={ref} {...stripMotionProps(props)} />;
  }),
  li: React.forwardRef<HTMLLIElement, MotionProps>(function MotionLi(props, ref) {
    return <li ref={ref} {...stripMotionProps(props)} />;
  }),
};

export function AnimatePresence({ children }: { children?: ReactNode; mode?: string }) {
  return <>{children}</>;
}
