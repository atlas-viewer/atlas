import React from 'react';
import { examples } from './examples';
import { Listing } from './Source';

const story = examples.find(({ id }) => id === 'hokusai')!;

export default function QuickStart() {
  return <Listing story={story} initial="JavaScript" />;
}
