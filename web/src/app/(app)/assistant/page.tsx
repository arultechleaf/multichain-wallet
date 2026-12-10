'use client';
import { AiChat } from '../../../components/AiChat';
import { Card } from '../../../components/ui';

export default function AssistantPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">AI assistant</h1>
      <Card className="h-[calc(100vh-14rem)]"><AiChat /></Card>
    </div>
  );
}
