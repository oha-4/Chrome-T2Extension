import { Account, accountBucket } from './Account'
import { Matrix, matrixBucket } from './Matrix'

export type Credentials = { account: Account; matrix: Matrix['value'] }

export type CredentialsResult =
  | { ok: true; credentials: Credentials }
  | { ok: false; error: 'ACCOUNT_NOT_SET' | 'MATRIX_NOT_SET' | 'LOAD_FAILURE' }

const isCompleteMatrix = (value: unknown): value is Matrix['value'] =>
  Array.isArray(value) &&
  value.length === 10 &&
  value.every((row) => Array.isArray(row) && row.length === 7)

export const loadCredentials = async (): Promise<CredentialsResult> => {
  try {
    const [account, matrix] = await Promise.all([
      accountBucket.get(),
      matrixBucket.get(),
    ])
    if (!account.id || !account.password) {
      return { ok: false, error: 'ACCOUNT_NOT_SET' }
    }
    if (!isCompleteMatrix(matrix.value)) {
      return { ok: false, error: 'MATRIX_NOT_SET' }
    }
    return { ok: true, credentials: { account, matrix: matrix.value } }
  } catch {
    return { ok: false, error: 'LOAD_FAILURE' }
  }
}
