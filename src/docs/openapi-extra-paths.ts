/**
 * Extra OpenAPI paths not in the core openapi.ts body —
 * signup, payments, profile/security, remaining super-admin.
 */
export function buildExtraOpenApiPaths(bearer: { BearerAuth: never[] }[]) {
  const signupAadhaarRequest = {
    post: {
      summary: 'Start Aadhaar OTP (manual KYC)',
      description:
        'Creates a signup session. Use a **fresh** 12-digit Aadhaar (not seed users). Mock OTP is `123456`.',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['aadhaarNumber'],
              properties: {
                aadhaarNumber: {
                  type: 'string',
                  example: '354136431636',
                },
              },
            },
          },
        },
      },
      responses: {
        '200': {
          description:
            'Returns sessionId (save it). In development may include mockOtpHint.',
        },
      },
    },
  };

  const signupAadhaarResend = {
    post: {
      summary: 'Resend Aadhaar OTP',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['sessionId'],
              properties: {
                sessionId: { type: 'string', example: '<from request-otp>' },
              },
            },
          },
        },
      },
      responses: { '200': { description: 'OTP resent' } },
    },
  };

  const signupAadhaarVerify = {
    post: {
      summary: 'Verify Aadhaar OTP — seals KYC profile',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['sessionId', 'otp'],
              properties: {
                sessionId: { type: 'string' },
                otp: { type: 'string', example: '123456' },
              },
            },
          },
        },
      },
      responses: { '200': { description: 'KYC sealed on session' } },
    },
  };

  const signupDigilockerStart = {
    post: {
      summary: 'Start DigiLocker mock OAuth',
      description: 'Returns authorizationUrl. Mock callback code: `mock-digilocker-code`.',
      responses: {
        '200': {
          description: 'authorizationUrl + session/state',
        },
      },
    },
  };

  const signupDigilockerCallback = {
    get: {
      summary: 'DigiLocker callback',
      parameters: [
        {
          name: 'code',
          in: 'query',
          required: true,
          schema: { type: 'string', example: 'mock-digilocker-code' },
        },
        {
          name: 'state',
          in: 'query',
          required: true,
          schema: { type: 'string' },
        },
      ],
      responses: {
        '200': {
          description: 'JSON if Accept: application/json; else redirect',
        },
      },
    },
  };

  const signupSession = {
    get: {
      summary: 'Get signup session status + sealed profile',
      parameters: [
        {
          name: 'sessionId',
          in: 'path',
          required: true,
          schema: { type: 'string' },
        },
      ],
      responses: { '200': { description: 'Session' } },
    },
  };

  const signupComplete = {
    post: {
      summary: 'Complete registration — creates user + tokens',
      description:
        'Requires verified signup session **and** a confirmed signup payment (`paymentId` from POST /auth/payments/confirm).',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['sessionId', 'phone', 'paymentId'],
              properties: {
                sessionId: { type: 'string' },
                countryCode: { type: 'string', default: '+91', example: '+91' },
                phone: { type: 'string', example: '9876543210' },
                currentAddress: {
                  type: 'object',
                  description:
                    'Optional current address (Street / Area, city, state, pincode, country)',
                  required: ['street', 'city', 'state', 'pincode'],
                  properties: {
                    street: {
                      type: 'string',
                      description: 'Street / Area',
                      example: '42, MG Road, Koramangala',
                    },
                    city: { type: 'string', example: 'Bengaluru' },
                    state: { type: 'string', example: 'Karnataka' },
                    pincode: {
                      type: 'string',
                      example: '560034',
                      pattern: '^\\d{6}$',
                    },
                    country: {
                      type: 'string',
                      example: 'India',
                      default: 'India',
                    },
                  },
                },
                paymentId: {
                  type: 'string',
                  description: 'From payments/confirm response',
                  example: 'pay_demo_...',
                },
              },
            },
          },
        },
      },
      responses: {
        '201': {
          description: 'User created; accessToken + refreshToken returned',
        },
      },
    },
  };

  function registerPaths(tag: string, base: string) {
    return {
      [`${base}/aadhaar/request-otp`]: {
        post: { ...signupAadhaarRequest.post, tags: [tag] },
      },
      [`${base}/aadhaar/resend-otp`]: {
        post: { ...signupAadhaarResend.post, tags: [tag] },
      },
      [`${base}/aadhaar/verify-otp`]: {
        post: { ...signupAadhaarVerify.post, tags: [tag] },
      },
      [`${base}/digilocker/start`]: {
        post: { ...signupDigilockerStart.post, tags: [tag] },
      },
      [`${base}/digilocker/callback`]: {
        get: { ...signupDigilockerCallback.get, tags: [tag] },
      },
      [`${base}/session/{sessionId}`]: {
        get: { ...signupSession.get, tags: [tag] },
      },
      [`${base}/complete`]: {
        post: { ...signupComplete.post, tags: [tag] },
      },
    };
  }

  return {
    ...registerPaths('Agent Signup', '/auth/agent/register'),
    ...registerPaths('Bidder Signup', '/auth/bidder/register'),

    '/auth/payments/create-order': {
      post: {
        tags: ['Signup Payment'],
        summary: 'Create demo signup fee order',
        description:
          'Call after Aadhaar/DigiLocker verify. Pass the same sessionId. role = agent | bidder.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['role', 'sessionId'],
                properties: {
                  role: {
                    type: 'string',
                    enum: ['agent', 'bidder'],
                    example: 'agent',
                  },
                  sessionId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'orderId for confirm step' },
        },
      },
    },
    '/auth/payments/confirm': {
      post: {
        tags: ['Signup Payment'],
        summary: 'Confirm demo payment',
        description:
          'Returns paymentId — required by register/complete. paymentId optional (auto-generated if omitted).',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['orderId'],
                properties: {
                  orderId: { type: 'string', example: 'order_demo_...' },
                  paymentId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'paymentId to pass into /complete' },
        },
      },
    },
    '/auth/payments/{orderId}': {
      get: {
        tags: ['Signup Payment'],
        summary: 'Get payment order status',
        parameters: [
          {
            name: 'orderId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: { '200': { description: 'Order' } },
      },
    },

    '/auth/profile': {
      patch: {
        tags: ['Auth'],
        summary: 'Update profile (phone2 / address / nominees)',
        description:
          'Nominees can be added (max 2) but cannot be changed or removed once linked. The nomineeUserIds list must include every already-linked nominee.',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  phone2: { type: 'string', example: '9888888888' },
                  currentAddress: {
                    type: 'object',
                    nullable: true,
                    description:
                      'Street / Area, city, state, pincode, country (same shape as aadhaarAddress)',
                    required: ['street', 'city', 'state', 'pincode'],
                    properties: {
                      street: {
                        type: 'string',
                        description: 'Street / Area',
                        example: '42, MG Road, Koramangala',
                      },
                      city: { type: 'string', example: 'Bengaluru' },
                      state: { type: 'string', example: 'Karnataka' },
                      pincode: {
                        type: 'string',
                        example: '560034',
                        pattern: '^\\d{6}$',
                      },
                      country: {
                        type: 'string',
                        example: 'India',
                        default: 'India',
                      },
                    },
                  },
                  nomineeUserIds: {
                    type: 'array',
                    description:
                      'Full nominee list after the update. Existing nominee ids must be kept; only new ids may be appended. Max 2. Once added, a nominee cannot be replaced or removed.',
                    items: {
                      type: 'string',
                      pattern: '^[a-fA-F0-9]{24}$',
                    },
                    maxItems: 2,
                  },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/auth/preferences': {
      get: {
        tags: ['Auth'],
        summary: 'Get UI preferences (theme / currency / dateFormat)',
        description:
          'Cross-portal preferences for the authenticated user (any role).',
        security: bearer,
        responses: {
          '200': {
            description:
              'Returns { theme, currency, dateFormat }. Defaults: system / INR / DD/MM/YYYY.',
          },
        },
      },
      patch: {
        tags: ['Auth'],
        summary: 'Update UI preferences (partial)',
        description:
          'Provide at least one of theme, currency, dateFormat. Shared across all portals.',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  theme: {
                    type: 'string',
                    enum: ['system', 'light', 'dark'],
                    example: 'dark',
                  },
                  currency: {
                    type: 'string',
                    enum: ['INR', 'USD', 'EUR'],
                    example: 'INR',
                  },
                  dateFormat: {
                    type: 'string',
                    enum: ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'],
                    example: 'DD/MM/YYYY',
                  },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated preferences object' } },
      },
    },
    '/auth/profile/nominee-search': {
      get: {
        tags: ['Auth'],
        summary: 'Search nominee candidates by phone',
        security: bearer,
        parameters: [
          {
            name: 'q',
            in: 'query',
            required: true,
            schema: { type: 'string', minLength: 10, example: '9888888883' },
          },
        ],
        responses: { '200': { description: 'Matches' } },
      },
    },
    '/auth/profile/nominee-change-requests/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get latest nominee change request for the signed-in user',
        description:
          'Agent or bidder. Returns { request } with the latest request, or request: null.',
        security: bearer,
        responses: { '200': { description: 'Latest nominee change request' } },
      },
    },
    '/auth/profile/nominee-change-requests': {
      post: {
        tags: ['Auth'],
        summary: 'Request a nominee change',
        description:
          'Agent or bidder. Creates a pending replace request. Nominees stay unchanged until super-admin approves.',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: [
                  'currentNomineeUserId',
                  'requestedNomineeUserId',
                  'reason',
                ],
                properties: {
                  currentNomineeUserId: {
                    type: 'string',
                    pattern: '^[a-fA-F0-9]{24}$',
                  },
                  requestedNomineeUserId: {
                    type: 'string',
                    pattern: '^[a-fA-F0-9]{24}$',
                  },
                  reason: { type: 'string', minLength: 5, maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Pending nominee change request' } },
      },
    },
    '/super-admin/nominee-change-requests': {
      get: {
        tags: ['Super Admin'],
        summary: 'List nominee change requests',
        security: bearer,
        parameters: [
          {
            name: 'status',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['pending', 'approved', 'rejected'],
            },
          },
          {
            name: 'role',
            in: 'query',
            schema: { type: 'string', enum: ['agent', 'bidder'] },
          },
          {
            name: 'q',
            in: 'query',
            schema: { type: 'string' },
          },
        ],
        responses: { '200': { description: 'Nominee change request list' } },
      },
    },
    '/super-admin/nominee-change-requests/{id}/approve': {
      post: {
        tags: ['Super Admin'],
        summary: 'Approve a nominee change request',
        description:
          'Replaces only the requested current nominee. Manager / full super-admin.',
        security: bearer,
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
          },
        ],
        responses: { '200': { description: 'Approved request' } },
      },
    },
    '/super-admin/nominee-change-requests/{id}/reject': {
      post: {
        tags: ['Super Admin'],
        summary: 'Reject a nominee change request',
        security: bearer,
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reviewNote'],
                properties: {
                  reviewNote: { type: 'string', minLength: 5, maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Rejected request' } },
      },
    },
    '/auth/security': {
      get: {
        tags: ['Auth'],
        summary: 'Security status (2FA / screen lock / biometric)',
        security: bearer,
        responses: { '200': { description: 'Status + allowed methods' } },
      },
      post: {
        tags: ['Auth'],
        summary: 'Configure security method',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['method', 'enabled'],
                properties: {
                  method: {
                    type: 'string',
                    enum: ['totp', 'screen_lock', 'biometric'],
                  },
                  enabled: { type: 'boolean' },
                  pin: { type: 'string' },
                  currentPin: { type: 'string' },
                  totp: { type: 'string' },
                  webauthnResponse: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated' } },
      },
    },
    '/auth/security/unlock': {
      post: {
        tags: ['Auth'],
        summary: 'Unlock after screen lock',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['method'],
                properties: {
                  method: {
                    type: 'string',
                    enum: ['pin', 'totp', 'biometric'],
                  },
                  pin: { type: 'string' },
                  totp: { type: 'string' },
                  webauthnResponse: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Unlocked' } },
      },
    },

    '/super-admin/permissions': {
      get: {
        tags: ['Super Admin'],
        summary: 'Permission catalog for provisioning',
        security: bearer,
        responses: { '200': { description: 'Assignable sets + tiers' } },
      },
    },
    '/super-admin/staff': {
      get: {
        tags: ['Super Admin'],
        summary: 'List super-admin staff',
        security: bearer,
        parameters: [
          {
            name: 'status',
            in: 'query',
            schema: {
              type: 'string',
              enum: ['active', 'inactive', 'blocked'],
            },
          },
          { name: 'q', in: 'query', schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'List' } },
      },
      post: {
        tags: ['Super Admin'],
        summary: 'Create super-admin staff (* only)',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'phone', 'aadhaarNumber'],
                properties: {
                  name: { type: 'string', example: 'Platform Editor' },
                  countryCode: { type: 'string', default: '+91' },
                  phone: { type: 'string', example: '9777777777' },
                  aadhaarNumber: {
                    type: 'string',
                    example: '777777777777',
                  },
                  tier: {
                    type: 'string',
                    enum: ['full', 'manager', 'editor'],
                    default: 'editor',
                  },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/super-admin/admins': {
      get: {
        tags: ['Super Admin'],
        summary: '[Deprecated] List branch stores (alias)',
        deprecated: true,
        security: bearer,
        responses: { '200': { description: 'Same as /branch-stores' } },
      },
      post: {
        tags: ['Super Admin'],
        summary: '[Deprecated] Create branch store (alias)',
        deprecated: true,
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateBranchStoreBody' },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/super-admin/media/upload': {
      post: {
        tags: ['Super Admin', 'Media'],
        summary: 'Upload branding image to S3',
        description:
          'Multipart upload. Call only from Save handlers — not on file select. Returns publicUrl to store in branding.',
        security: bearer,
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file', 'purpose'],
                properties: {
                  file: { type: 'string', format: 'binary' },
                  purpose: {
                    type: 'string',
                    enum: [
                      'agent_logo',
                      'bidder_app_logo',
                      'agent_login_image',
                      'bidder_app_splash',
                      'bidder_app_onboarding',
                      'agent_banner',
                      'bidder_app_banner',
                    ],
                  },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Uploaded — { key, publicUrl, purpose, contentType, byteSize }',
          },
        },
      },
    },
    '/super-admin/branding/{scope}': {
      get: {
        tags: ['Super Admin', 'Branding'],
        summary: 'Get branding config (admin)',
        security: bearer,
        parameters: [
          {
            name: 'scope',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['agent', 'bidder-app'] },
          },
        ],
        responses: { '200': { description: 'Branding document or empty defaults' } },
      },
      put: {
        tags: ['Super Admin', 'Branding'],
        summary: 'Upsert branding config',
        description:
          'JSON body with URLs (after media/upload). Replaces banners/onboarding/loginImages wholesale.',
        security: bearer,
        parameters: [
          {
            name: 'scope',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['agent', 'bidder-app'] },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  appName: { type: 'string' },
                  logoUrl: { type: 'string' },
                  splash: {
                    type: 'object',
                    properties: {
                      imageUrl: { type: 'string' },
                      backgroundColor: { type: 'string' },
                    },
                  },
                  loginImages: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  showLogoOnLogin: { type: 'boolean' },
                  banners: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        imageUrl: { type: 'string' },
                        title: { type: 'string' },
                        linkUrl: { type: 'string' },
                        active: { type: 'boolean' },
                        sortOrder: { type: 'integer' },
                      },
                    },
                  },
                  onboarding: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        imageUrl: { type: 'string' },
                        title: { type: 'string' },
                        body: { type: 'string' },
                        sortOrder: { type: 'integer' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated branding' } },
      },
    },
    '/super-admin/dashboard': {
      get: {
        tags: ['Super Admin'],
        summary: 'Dashboard counts, trends, monthly series, and custom chits',
        security: bearer,
        responses: { '200': { description: 'Dashboard metrics' } },
      },
    },
    '/super-admin/analytics/by-city': {
      get: {
        tags: ['Super Admin'],
        summary: 'Location-wise member counts by state, city, and area',
        security: bearer,
        parameters: [
          { name: 'state', in: 'query', schema: { type: 'string' } },
          { name: 'city', in: 'query', schema: { type: 'string' } },
          { name: 'area', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description:
              'items keep State/District/Area/details; totals and filter catalogs included',
          },
        },
      },
    },
    '/super-admin/chits/{id}/block': {
      post: {
        tags: ['Super Admin'],
        summary: 'Block a chit with a reason',
        security: bearer,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reason'],
                properties: {
                  reason: { type: 'string', minLength: 5, maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Blocked chit' } },
      },
    },
    '/super-admin/chits/{id}/unblock': {
      post: {
        tags: ['Super Admin'],
        summary: 'Unblock a chit with a reason',
        security: bearer,
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reason'],
                properties: {
                  reason: { type: 'string', minLength: 5, maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Unblocked chit' } },
      },
    },
    '/branding/{scope}': {
      get: {
        tags: ['Branding'],
        summary: 'Public branding for agent / bidder-app',
        description: 'No auth. Short Cache-Control for login/splash screens.',
        parameters: [
          {
            name: 'scope',
            in: 'path',
            required: true,
            schema: { type: 'string', enum: ['agent', 'bidder-app'] },
          },
        ],
        responses: { '200': { description: 'Branding document or empty defaults' } },
      },
    },
  };
}
