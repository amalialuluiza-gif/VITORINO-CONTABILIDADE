# Security Specification — ContábilPrazo

## 1. Data Invariants
1. **Acesso Restrito ao Escritório (LGPD):** Apenas usuários autenticados via Google com `email_verified == true` que possuam registro ativo em `/members/{uid}` (ou convite válido em `/office_invites/{emailKey}` / bootstrap admin) podem acessar dados do escritório.
2. **Isolamento de PII:** E-mails individuais ficam isolados em `/members/{uid}` (leitura restrita ao próprio usuário ou administrador) e `/office_invites/{emailKey}`. O diretório operacional `/staff_directory/{uid}` expõe apenas `nome` e `papel` para atribuição de responsável.
3. **Sem Senhas nem Certificados Digitais:** Nenhuma coleção aceita campos extras ("shadow fields") e o schema proíbe armazenamento de credenciais ou certificados digitais.
4. **Consultas Seguras (`list`):** Todas as consultas em coleções compartilhadas validam `request.auth.uid in resource.data.memberUids` diretamente no documento, sem `get()`/`exists()` dentro de blocos `allow list`.
5. **Integridade Temporal & Imutabilidade:** `createdAt == request.time` na criação, `updatedAt == request.time` na atualização, `createdAt` imutável após criação, e logs em `/auditoria` são estritamente imutáveis (somente criação).

## 2. Dirty Dozen Payloads (Devem retornar PERMISSION_DENIED)
1. **Unauthenticated Read:** Leitura de `/clientes` sem `request.auth`.
2. **Unverified Email Spoof:** Usuário com `email == 'amalialuluiza@gmail.com'` e `email_verified == false`.
3. **Unauthorized Outsider List:** Usuário externo autenticado tentando listar `/clientes` sem estar em `resource.data.memberUids`.
4. **Self-Privilege Escalation:** Usuário convidado como `'colaborador'` tentando criar `/members/{uid}` com `papel: 'admin'`.
5. **PII Blanket Read:** Colaborador tentando ler `/members/{otherUid}` de outro usuário.
6. **Shadow Field Injection:** Criação ou atualização em `/clientes` incluindo campo extra `{ senhaCertificado: "1234" }`.
7. **ID Poisoning:** Tentativa de criação em `/clientes/{id}` com ID maior que 128 chars ou caracteres inválidos (`../hack`).
8. **Type / Boundary Poisoning:** Criação em `/obrigacoes` com `observacao` de 5000 caracteres (> 600) ou `status` inválido (`"ignorado"`).
9. **Timestamp Spoofing:** Criação de `/obrigacoes` com `createdAt` retroativo em vez de `request.time`.
10. **Audit Tampering:** Tentativa de `update` ou `delete` em `/auditoria/{logId}`.
11. **Non-Admin Rule Deletion:** Colaborador tentando excluir regra em `/regras_obrigacoes/{regraId}` ou convidar usuário em `/office_invites`.
12. **Client-Side MemberUids Hijack:** Criação de `/clientes` sem incluir o próprio `request.auth.uid` em `memberUids` ou com array acima do limite (10).
