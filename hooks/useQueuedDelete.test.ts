import React from 'react';
import { act, create } from 'react-test-renderer';
import { Alert } from 'react-native';
import { queueOperation } from '@/sync/queueOperation';
import { useQueuedDelete, type QueuedDeleteTarget } from './useQueuedDelete';

jest.mock('@/sync/queueOperation', () => ({
  queueOperation: jest.fn(),
}));

const mockedQueueOperation = queueOperation as jest.Mock;

type ConfirmDelete = ReturnType<typeof useQueuedDelete>['confirmDelete'];

type AlertButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void | Promise<void>;
};

function TestComponent({
  onReady,
}: {
  onReady: (confirmDelete: ConfirmDelete) => void;
}) {
  const { confirmDelete } = useQueuedDelete({
    entityType: 'house',
    confirmTitle: 'Удалить дом',
    confirmMessage: 'Вы уверены, что хотите удалить этот дом?',
    failureMessage: 'Не удалось удалить дом. Попробуйте снова.',
  });
  onReady(confirmDelete);
  return null;
}

describe('useQueuedDelete', () => {
  let confirmDelete: ConfirmDelete;
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedQueueOperation.mockResolvedValue(undefined);
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    act(() => {
      create(
        React.createElement(TestComponent, {
          onReady: (cd) => {
            confirmDelete = cd;
          },
        }),
      );
    });
  });

  afterEach(() => {
    alertSpy.mockRestore();
  });

  function lastAlertButtons(): AlertButton[] {
    const call = alertSpy.mock.calls[alertSpy.mock.calls.length - 1];
    return call[2] as AlertButton[];
  }

  function destructivePress(): () => void | Promise<void> {
    const button = lastAlertButtons().find((b) => b.style === 'destructive');
    if (!button?.onPress) throw new Error('destructive button missing onPress');
    return button.onPress;
  }

  const validTarget: QueuedDeleteTarget = {
    localId: 'h-1',
    endpointTemplate: '/houses/h-1',
    applyLocally: jest.fn(async () => {}),
  };

  it('shows the confirmation alert with the configured title, message and buttons', () => {
    confirmDelete(() => validTarget, jest.fn());

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith(
      'Удалить дом',
      'Вы уверены, что хотите удалить этот дом?',
      expect.any(Array),
    );
    const buttons = lastAlertButtons();
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Отмена', 'cancel'],
      ['Удалить', 'destructive'],
    ]);
    // Cancel has no onPress — dismissing the alert is a no-op, exactly like
    // every one of the original call sites.
    expect(buttons[0].onPress).toBeUndefined();
  });

  it('calls queueOperation with the resolved target, entityType and undefined body, then onSuccess', async () => {
    const onSuccess = jest.fn();
    confirmDelete(() => validTarget, onSuccess);

    await act(async () => {
      await destructivePress()();
    });

    expect(mockedQueueOperation).toHaveBeenCalledTimes(1);
    expect(mockedQueueOperation).toHaveBeenCalledWith({
      primaryEntity: { type: 'house', localId: 'h-1' },
      affectedEntities: [{ type: 'house', localId: 'h-1' }],
      method: 'DELETE',
      endpointTemplate: '/houses/h-1',
      body: undefined,
      applyLocally: validTarget.applyLocally,
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('includes baseUpdatedAt in affectedEntities when resolveTarget returns one', async () => {
    const onSuccess = jest.fn();
    const targetWithBaseUpdatedAt: QueuedDeleteTarget = {
      ...validTarget,
      baseUpdatedAt: '2026-07-01T12:00:00.000Z',
    };
    confirmDelete(() => targetWithBaseUpdatedAt, onSuccess);

    await act(async () => {
      await destructivePress()();
    });

    expect(mockedQueueOperation).toHaveBeenCalledWith({
      primaryEntity: { type: 'house', localId: 'h-1' },
      affectedEntities: [
        {
          type: 'house',
          localId: 'h-1',
          baseUpdatedAt: '2026-07-01T12:00:00.000Z',
        },
      ],
      method: 'DELETE',
      endpointTemplate: '/houses/h-1',
      body: undefined,
      applyLocally: targetWithBaseUpdatedAt.applyLocally,
    });
  });

  it('does not call queueOperation or onSuccess, and shows the generic failure alert, when resolveTarget throws (entity not loaded guard)', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const onSuccess = jest.fn();
    const guardError = new Error('Дом не загружен');
    confirmDelete(() => {
      throw guardError;
    }, onSuccess);

    await act(async () => {
      await destructivePress()();
    });

    expect(mockedQueueOperation).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenLastCalledWith(
      'Ошибка',
      'Не удалось удалить дом. Попробуйте снова.',
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith('Delete error:', guardError);

    consoleErrorSpy.mockRestore();
  });

  it('shows the generic failure alert (not the underlying error) when queueOperation itself rejects', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const queueError = new Error('boom');
    mockedQueueOperation.mockRejectedValueOnce(queueError);
    const onSuccess = jest.fn();

    confirmDelete(() => validTarget, onSuccess);

    await act(async () => {
      await destructivePress()();
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenLastCalledWith(
      'Ошибка',
      'Не удалось удалить дом. Попробуйте снова.',
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith('Delete error:', queueError);

    consoleErrorSpy.mockRestore();
  });

  it('does not swallow onSuccess errors silently elsewhere — they are still caught and reported the same way', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const onSuccessError = new Error('mutate failed');
    const onSuccess = jest.fn(async () => {
      throw onSuccessError;
    });

    confirmDelete(() => validTarget, onSuccess);

    await act(async () => {
      await destructivePress()();
    });

    expect(mockedQueueOperation).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenLastCalledWith(
      'Ошибка',
      'Не удалось удалить дом. Попробуйте снова.',
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith('Delete error:', onSuccessError);

    consoleErrorSpy.mockRestore();
  });
});
