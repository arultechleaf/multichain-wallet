'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type NodeStatus, checkNodes } from '../chains/nodes';
import { getChain } from '../constants/chains';

/** Sync and latency of a chain's nodes, checked on open and every 30 s while the screen is shown. */
export function useNodeStatus(chainId: string) {
  const [nodes, setNodes] = useState<NodeStatus[] | null>(null);
  const run = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++run.current;
    const list = await checkNodes(getChain(chainId));
    if (id === run.current) setNodes(list);
  }, [chainId]);
  useEffect(() => {
    setNodes(null);
    void refresh();
    const t = setInterval(refresh, 30_000);
    return () => { clearInterval(t); run.current++; };
  }, [refresh]);
  return { nodes, refresh };
}
