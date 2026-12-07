import assert from "node:assert/strict";
import test from "node:test";

import { POST } from
  "../src/app/api/vapi/tools/route";

const TEST_SECRET = "test-vapi-tool-secret";

function makeRequest(
  argumentsValue: unknown,
  authorization = `Bearer ${TEST_SECRET}`,
) {
  return new Request(
    "http://localhost/api/vapi/tools",
    {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: {
          type: "tool-calls",
          toolCallList: [
            {
              id: "tool-call-1",
              type: "function",
              function: {
                name: "searchLeaseProperties",
                arguments: argumentsValue,
              },
            },
          ],
        },
      }),
    },
  );
}

test.before(() => {
  process.env.VAPI_TOOL_SECRET = TEST_SECRET;
});

test("returns the approved listing for valid parameters", async () => {
  const response = await POST(
    makeRequest({
      zipCode: "90026",
      minimumBedrooms: 2,
    }),
  );

  assert.equal(response.status, 200);

  const body = await response.json();
  const payload = JSON.parse(body.results[0].result);

  assert.equal(
    payload.results[0].propertyId,
    "lease-201",
  );
  assert.equal(payload.results[0].monthlyRentUsd, 2450);
});

test("rejects a negative bedroom count", async () => {
  const response = await POST(
    makeRequest({
      zipCode: "90026",
      minimumBedrooms: -2,
    }),
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.match(
    body.results[0].error,
    /Invalid parameters/,
  );
  assert.equal(body.results[0].result, undefined);
});

test("rejects a ten-digit ZIP code", async () => {
  const response = await POST(
    makeRequest({
      zipCode: "9002612345",
      minimumBedrooms: 2,
    }),
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.match(
    body.results[0].error,
    /exactly five digits/,
  );
});

test("returns an empty result without inventing data", async () => {
  const response = await POST(
    makeRequest({
      zipCode: "99999",
      minimumBedrooms: 2,
    }),
  );

  const body = await response.json();
  const payload = JSON.parse(body.results[0].result);

  assert.deepEqual(payload.results, []);
});

test("rejects an invalid bearer secret", async () => {
  const response = await POST(
    makeRequest(
      {
        zipCode: "90026",
        minimumBedrooms: 2,
      },
      "Bearer wrong-secret",
    ),
  );

  assert.equal(response.status, 401);
  assert.deepEqual(
    await response.json(),
    { error: "Unauthorized." },
  );
});