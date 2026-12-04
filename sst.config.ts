/// <reference path="./.sst/platform/config.d.ts" />

/**
 * 1:1 video call — serverless signaling + TURN credentials.
 * Media is peer-to-peer (WebRTC); nothing here ever sees audio or video.
 */
export default $config({
  app(input) {
    const isProd = input?.stage === "prod";
    return {
      name: "video-call",
      home: "aws",
      removal: isProd ? "retain" : "remove",
      protect: isProd,
      providers: { aws: { region: "ap-south-1" } },
    };
  },

  async run() {
    const isProd = $app.stage === "prod";

    // Defaults for every Lambda: latest Node LTS on Graviton, 7-day logs.
    $transform(sst.aws.Function, (args) => {
      args.runtime ??= "nodejs24.x";
      args.architecture ??= "arm64";
      args.logging ??= { retention: "1 week" };
      args.memory ??= "256 MB";
      args.timeout ??= "10 seconds";
    });

    // Access logs without caller IPs or user agents (privacy: log route + status only).
    type AccessLog = aws.types.input.apigatewayv2.StageAccessLogSettings;
    // `$context.eventType` exists only on WebSocket APIs; HTTP APIs reject it.
    const privacyAccessLog = (
      settings: $util.Input<AccessLog> | undefined,
      kind: "websocket" | "http",
    ) =>
      $output(settings!).apply((s) => ({
        ...s,
        format: JSON.stringify({
          requestTime: "$context.requestTime",
          requestId: "$context.requestId",
          ...(kind === "websocket" ? { eventType: "$context.eventType" } : {}),
          routeKey: "$context.routeKey",
          status: "$context.status",
          integrationStatus: "$context.integrationStatus",
          error: "$context.error.message",
        }),
      }));

    // ---- Secrets (set with `sst secret set <Name> <value> [--stage prod]`) ----
    const turnKeyId = new sst.Secret("CloudflareTurnKeyId");
    const turnApiToken = new sst.Secret("CloudflareTurnApiToken");
    // Only someone holding this key can create rooms (POST /rooms).
    const adminKey = new sst.Secret("AdminKey");

    // ---- DynamoDB: rooms, room membership, connection lookup; 24h TTL ----
    const table = new sst.aws.Dynamo("Connections", {
      fields: { pk: "string", sk: "string", gsi1pk: "string", createdAt: "number" },
      primaryIndex: { hashKey: "pk", rangeKey: "sk" },
      // The admin's room list: every room record has gsi1pk = "ROOMS".
      globalIndexes: { ByCreated: { hashKey: "gsi1pk", rangeKey: "createdAt" } },
      ttl: "expiresAt",
      // SST defaults to on-demand (PAY_PER_REQUEST) billing.
    });

    // ---- Signaling: WebSocket API ----
    const ws = new sst.aws.ApiGatewayWebSocket("Signaling", {
      accessLog: { retention: "1 week" },
      transform: {
        api: (args) => {
          args.routeSelectionExpression = "$request.body.action";
        },
        stage: (args) => {
          args.accessLogSettings = privacyAccessLog(args.accessLogSettings, "websocket");
          // Conservative limits: a call needs a handful of messages per second at most.
          args.defaultRouteSettings = { throttlingBurstLimit: 100, throttlingRateLimit: 50 };
        },
      },
    });

    // Signaling Lambdas get only the table and execute-api:ManageConnections
    // (linking `ws` grants exactly that action on this API's @connections).
    const signaling = (file: string) => ({
      handler: `packages/functions/src/signaling/${file}.handler`,
      link: [table, ws],
    });
    ws.route("$connect", signaling("connect"));
    ws.route("$disconnect", signaling("disconnect"));
    ws.route("$default", signaling("default"));
    ws.route("join", signaling("join"));
    ws.route("signal", signaling("signal"));
    ws.route("ping", signaling("ping"));

    // ---- HTTP API: GET /ice ----
    const http = new sst.aws.ApiGatewayV2("Http", {
      // CORS is answered by the Lambda so it can allow exactly the site's origin
      // (API-level CORS would create a cycle: site → api url → cors → site url).
      cors: false,
      accessLog: { retention: "1 week" },
      transform: {
        api: (args) => {
          // SST turns `cors: false` into an empty corsConfiguration ({}), which still
          // enables API Gateway's CORS handling and strips the Lambda's CORS headers.
          delete args.corsConfiguration;
        },
        stage: (args) => {
          args.accessLogSettings = privacyAccessLog(args.accessLogSettings, "http");
          args.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };
        },
      },
    });

    // ---- Frontend: S3 + CloudFront ----
    const site = new sst.aws.StaticSite("Web", {
      path: "packages/web",
      build: { command: "pnpm run build", output: "dist" },
      environment: {
        VITE_WS_URL: ws.url,
        VITE_API_URL: http.url,
      },
      // SPA fallback: unknown paths (e.g. /call/<id>) are served index.html,
      // because errorPage defaults to indexPage.
      //
      // Optional custom domain (DNS must be in Route 53, or see SST docs for other DNS):
      // domain: isProd ? "call.example.com" : undefined,
    });

    const allowedOrigins = isProd
      ? site.url.apply((u) => (u ?? "").replace(/\/$/, ""))
      : site.url.apply((u) =>
          [u, "http://localhost:5173", "http://127.0.0.1:5173"]
            .filter(Boolean)
            .map((o) => o!.replace(/\/$/, ""))
            .join(","),
        );

    // The ICE Lambda gets only its two secrets (no IAM permissions at all).
    http.route("GET /ice", {
      handler: "packages/functions/src/ice/handler.handler",
      link: [turnKeyId, turnApiToken],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });

    // Room management. Creating a room needs the admin key; checking status is public.
    // Admin only (x-admin-key): create, list, and re-issue host tokens.
    http.route("POST /rooms", {
      handler: "packages/functions/src/rooms/create.handler",
      link: [table, adminKey],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });
    http.route("GET /rooms", {
      handler: "packages/functions/src/rooms/list.handler",
      link: [table, adminKey],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });
    http.route("POST /rooms/{roomId}/host", {
      handler: "packages/functions/src/rooms/host.handler",
      link: [table, adminKey],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });
    http.route("DELETE /rooms/{roomId}", {
      handler: "packages/functions/src/rooms/delete.handler",
      link: [table, adminKey],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });
    // Host (x-host-token) or admin: end the call and expire the link for good.
    // Linking `ws` lets it tell connected guests `room-ended`.
    http.route("POST /rooms/{roomId}/end", {
      handler: "packages/functions/src/rooms/end.handler",
      link: [table, adminKey, ws],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });
    // Public: a guest's pre-join status check.
    http.route("GET /rooms/{roomId}", {
      handler: "packages/functions/src/rooms/status.handler",
      link: [table],
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });

    // CORS preflight for the browser. POST /rooms sends a custom header, which
    // triggers an OPTIONS preflight; this answers it for every HTTP route.
    http.route("OPTIONS /{proxy+}", {
      handler: "packages/functions/src/http/preflight.handler",
      environment: { ALLOWED_ORIGINS: allowedOrigins },
    });

    return {
      web: site.url,
      wsUrl: ws.url,
      apiUrl: http.url,
    };
  },
});
