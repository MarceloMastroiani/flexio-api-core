-- Add-on Chat con IA: tablas aisladas con prefijo ai_chat_.
-- Para desinstalar el add-on, crear una migración nueva que elimine estas tablas.

-- CreateTable
CREATE TABLE "ai_chat_conversations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_chat_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_chat_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "content" TEXT NOT NULL,
    "blocks" JSONB,
    "status" VARCHAR(16) NOT NULL DEFAULT 'completed',
    "model" VARCHAR(64),
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_chat_usage_daily" (
    "id" TEXT NOT NULL,
    "scope" VARCHAR(16) NOT NULL,
    "scopeId" VARCHAR(128) NOT NULL,
    "dayKey" VARCHAR(10) NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" BIGINT NOT NULL DEFAULT 0,
    "outputTokens" BIGINT NOT NULL DEFAULT 0,
    "cacheReadTokens" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_chat_usage_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_chat_tool_call_audits" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT,
    "requestId" TEXT NOT NULL,
    "toolName" VARCHAR(64) NOT NULL,
    "params" JSONB NOT NULL,
    "outcome" VARCHAR(16) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "errorCode" VARCHAR(64),

    CONSTRAINT "ai_chat_tool_call_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_chat_conversations_userId_updatedAt_idx" ON "ai_chat_conversations"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "ai_chat_conversations_expiresAt_idx" ON "ai_chat_conversations"("expiresAt");

-- CreateIndex
CREATE INDEX "ai_chat_messages_conversationId_createdAt_idx" ON "ai_chat_messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_chat_usage_daily_dayKey_idx" ON "ai_chat_usage_daily"("dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "ai_chat_usage_daily_scope_scopeId_dayKey_key" ON "ai_chat_usage_daily"("scope", "scopeId", "dayKey");

-- CreateIndex
CREATE INDEX "ai_chat_tool_call_audits_userId_createdAt_idx" ON "ai_chat_tool_call_audits"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_chat_tool_call_audits_toolName_createdAt_idx" ON "ai_chat_tool_call_audits"("toolName", "createdAt");

-- CreateIndex
CREATE INDEX "ai_chat_tool_call_audits_createdAt_idx" ON "ai_chat_tool_call_audits"("createdAt");

-- AddForeignKey
ALTER TABLE "ai_chat_conversations" ADD CONSTRAINT "ai_chat_conversations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_chat_messages" ADD CONSTRAINT "ai_chat_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ai_chat_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
