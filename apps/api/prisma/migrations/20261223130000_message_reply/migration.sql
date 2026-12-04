-- Responder (citar) un mensaje desde el Chat Center (aditivo).
ALTER TABLE "Message" ADD COLUMN "replyToId" UUID;
