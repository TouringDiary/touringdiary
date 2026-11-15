import type { ItemActionsProps } from './suitcaseItemActionUtils';
import { useSuitcaseBlacklistActions } from './useSuitcaseBlacklistActions';
import { useSuitcaseCategoryActions } from './useSuitcaseCategoryActions';
import { useSuitcaseItemMutationActions } from './useSuitcaseItemMutationActions';

export const useSuitcaseItemActions = (props: ItemActionsProps) => {
  const blacklist = useSuitcaseBlacklistActions(props);
  const mutations = useSuitcaseItemMutationActions({
    ...props,
    pendingBlacklistRestoreRef: blacklist.pendingBlacklistRestoreRef,
  });
  const categories = useSuitcaseCategoryActions(props);

  return {
    handleUpdateItemConfirmed: mutations.handleUpdateItemConfirmed,
    handleDeleteItemConfirmed: mutations.handleDeleteItemConfirmed,
    handleAddItemConfirmed: mutations.handleAddItemConfirmed,
    handleSwapItemsInCategory: mutations.handleSwapItemsInCategory,
    handleDeleteCategoryConfirmed: categories.handleDeleteCategoryConfirmed,
    handleRestoreFromBlacklist: blacklist.handleRestoreFromBlacklist,
    handleRemoveFromBlacklist: blacklist.handleRemoveFromBlacklist,
  };
};
