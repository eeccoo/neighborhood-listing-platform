import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";
import { z } from "zod";

import approvedKnowledge from
  "../../../../../content/voice-assistant/approved-leasing-knowledge.json";

const SearchArgumentsSchema = z
  .object({
    zipCode: z.string().regex(/^[0-9]{5}$/),
    minimumBedrooms: z.number().int().min(0).max(20),
  })
  .strict();

const ToolCallSchema = z.object({
  id: z.string().min(1),
  type: z.literal("function"),
  function: z.object({
    name: z.string().min(1),
    arguments: z.unknown(),
  }),
});

const RequestSchema = z.object({
  message: z.object({
    type: z.literal("tool-calls"),
    toolCallList: z.array(ToolCallSchema).min(1),
  }),
});

function secretsMatch(
  receivedAuthorization: string | null,
  expectedSecret: string,
): boolean {
  const expected = `Bearer ${expectedSecret}`;

  if (
    receivedAuthorization === null ||
    receivedAuthorization.length !== expected.length
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(receivedAuthorization),
    Buffer.from(expected),
  );
}

export async function POST(request: Request) {
  const secret = process.env.VAPI_TOOL_SECRET;

  if (
    !secret ||
    !secretsMatch(
      request.headers.get("authorization"),
      secret,
    )
  ) {
    return NextResponse.json(
      { error: "Unauthorized." },
      { status: 401 },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON." },
      { status: 400 },
    );
  }

  const parsedRequest = RequestSchema.safeParse(body);

  if (!parsedRequest.success) {
    return NextResponse.json(
      { error: "Invalid Vapi tool-call payload." },
      { status: 400 },
    );
  }

  const results = parsedRequest.data.message.toolCallList.map(
    (toolCall) => {
      if (
        toolCall.function.name !==
        "searchLeaseProperties"
      ) {
        return {
          toolCallId: toolCall.id,
          error: "Unsupported tool.",
        };
      }

      const parsedArguments =
        SearchArgumentsSchema.safeParse(
          toolCall.function.arguments,
        );

      if (!parsedArguments.success) {
        return {
          toolCallId: toolCall.id,
          error:
            "Invalid parameters: zipCode must contain exactly five digits and minimumBedrooms must be a nonnegative whole number from 0 through 20.",
        };
      }

      const matches =
        parsedArguments.data.zipCode ===
          approvedKnowledge.address.zipCode &&
        approvedKnowledge.bedrooms >=
          parsedArguments.data.minimumBedrooms;

      const payload = {
        results: matches
          ? [
              {
                propertyId: approvedKnowledge.propertyId,
                name: approvedKnowledge.name,
                city: approvedKnowledge.address.city,
                state: approvedKnowledge.address.state,
                zipCode:
                  approvedKnowledge.address.zipCode,
                monthlyRentUsd:
                  approvedKnowledge.monthlyRentUsd,
                bedrooms: approvedKnowledge.bedrooms,
                bathrooms: approvedKnowledge.bathrooms,
                availability:
                  approvedKnowledge.availability,
                petPolicy:
                  approvedKnowledge.approvedKnowledgeStatement,
                utilitiesIncluded:
                  approvedKnowledge.utilitiesIncluded,
              },
            ]
          : [],
        source:
          "approved-synthetic-leasing-database",
      };

      return {
        toolCallId: toolCall.id,
        result: JSON.stringify(payload),
      };
    },
  );

  return NextResponse.json({ results });
}